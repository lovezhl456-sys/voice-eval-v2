"""只通过本机网关提交已确认的转写。执行前核对 GPT 型号、协议和目录修订。"""
import hashlib
import http.client
import json
import os
from pathlib import Path
import socket
import time
import threading

import verdict
import semantic
import label_draft

WORKFLOW = "eval.judge.gpt"
PROVIDER = "openai"
MODEL = "gpt-6.3-astra"
ENDPOINT = "/v1/chat/completions"
# 复核与标注共享同一工作流。查询模型版本不占生成并发。
SLOTS = threading.BoundedSemaphore(3)


class Declined(ConnectionError):
    """本机网关在调用模型前明确拒绝接单。"""

    def __init__(self, state):
        super().__init__(state)
        self.state = state


def rejected(status, raw):
    try:
        error = json.loads(raw)["error"]
        if error.get("type") != "gateway_error":
            return None
        code = error.get("code")
        if status == 429 and code in {"workflow_capacity", "capacity", "busy"}:
            return "BUSY"
        if status in {402, 403, 503} and code == "voice_budget":
            return "BUDGET"
    except (TypeError, ValueError, KeyError, AttributeError):
        pass
    return None


def binding(payload):
    matches = [r for r in payload["data"] if r.get("id") == WORKFLOW]
    if len(matches) != 1:
        raise ValueError("复核工作流未启用或不唯一")
    row = matches[0]
    version = row.get("revision")
    if (row.get("provider") != PROVIDER or row.get("upstream_model") != MODEL
            or row.get("endpoint") != ENDPOINT or row.get("external") is not True
            or type(version) is not int or version <= 0):
        raise ValueError("请核对 GPT 复核工作流的模型、服务与版本")
    return str(version)


def trusted(path):
    info = path.stat()
    if (not path.is_absolute() or path.is_symlink() or not path.is_file() or info.st_uid not in (0, os.getuid())
            or info.st_mode & 0o022):
        raise ValueError("请核对 GPT 复核配置及文件权限")
    return info.st_dev, info.st_ino, info.st_size, info.st_ctime_ns, info.st_mtime_ns


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class Engine:
    def __init__(self, config):
        self.identity = None
        self.config = Path(config)
        self.active = None
        self.revision = None
        self.version = None

    def close(self):
        # 取消只断开本次请求，模型的启动与空闲回收交给网关。
        conn = self.active
        if conn is not None and (sock := conn.sock) is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def exchange(self, cancel, data=None):
        if data is None:
            return self.transfer(cancel, None)
        if not SLOTS.acquire(timeout=5):
            raise Declined("BUSY")
        try:
            return self.transfer(cancel, data)
        finally:
            SLOTS.release()

    def transfer(self, cancel, data):
        conn = http.client.HTTPConnection("127.0.0.1", 8790, timeout=3 if data is None else 55)
        self.active = conn
        try:
            conn.connect()
            if cancel.is_set():
                raise ConnectionError("已停止")
            if data is None:
                conn.request("GET", "/v1/models")
            else:
                headers = {"Content-Type": "application/json", "X-Gateway-Expected-Provider": PROVIDER,
                           "X-Gateway-Expected-Model": MODEL, "X-Gateway-Expected-Revision": self.version}
                body = json.dumps(dict(data, model=WORKFLOW), ensure_ascii=False).encode()
                conn.request("POST", ENDPOINT, body, headers)
            with conn.getresponse() as result:
                if result.status != 200:
                    if data is not None and (reason := rejected(result.status, result.read(4096))):
                        raise Declined(reason)
                    raise ConnectionError("GPT 复核工作流不可用或日额度不足")
                if data is not None:
                    expected = {"Workflow": WORKFLOW, "Model": MODEL, "Provider": PROVIDER, "Revision": self.version}
                    if any(result.getheader("X-Gateway-"+k) != v for k, v in expected.items()):
                        raise ValueError("GPT 复核回执与预期不符")
                limit = 1024*1024 if data is None else 65536
                body = result.read(limit+1)
                if len(body) > limit or cancel.is_set():
                    raise ValueError("响应过长或复核已停止")
                return json.loads(body)
        finally:
            self.active = None
            conn.close()

    def current(self, cancel):
        info = trusted(self.config)
        if self.identity != info:
            cfg = self.config.read_bytes()
            if len(cfg) > 1024 or json.loads(cfg) != {"workflow": WORKFLOW, "provider": PROVIDER, "model": MODEL}:
                raise ValueError("请配置指定的 GPT 复核工作流")
            if trusted(self.config) != info:
                raise ValueError("复核配置已改动，请重新核对")
            versions = [hashlib.sha256(cfg).hexdigest(), digest(Path(__file__)), digest(Path(verdict.__file__)), digest(Path(semantic.__file__))]
            self.revision = hashlib.sha256("/".join(versions).encode()).hexdigest()
            self.identity = info
        self.version = binding(self.exchange(cancel))
        return hashlib.sha256((self.revision+"/"+self.version).encode()).hexdigest()

    def handle(self, req, cancel):
        revision = self.current(cancel)
        if isinstance(req, dict) and req.get("op") in ("label-profile", "label-draft"):
            version = hashlib.sha256((revision+"/"+digest(Path(label_draft.__file__))).encode()).hexdigest()
            if req == {"op": "label-profile"}:
                return {"revision": version}
            if req.get("revision") != version:
                raise ValueError("语义标注版本已变更")
            try:
                result = label_draft.generate(req, lambda data: self.exchange(cancel, data), MODEL)
            except Declined as exc:
                result = dict(state=exc.state, draft=None, inputTokens=0, outputTokens=0, cachedTokens=0, writtenTokens=0)
            return dict(**result, revision=version)
        if req == {"op": "profile"}:
            return {"revision": revision}
        if isinstance(req, dict) and req.get("op") == "semantic" and req.get("revision") == revision:
            result = semantic.judge(req, lambda data: self.exchange(cancel, data), MODEL)
            return dict(**result, revision=revision)
        if (not isinstance(req, dict) or set(req) != {"op", "question", "answer", "cut", "revision", "code", "more"}
                or req["op"] not in ("check", "topic") or req["revision"] != revision
                or not isinstance(req["more"], bool)):
            raise ValueError("请重新核对版本和输入范围")
        a, b = req["question"], req["answer"]
        code, second = req["code"], req["op"] == "topic"
        if (second and code not in verdict.FOLLOW) or (not second and code != ""):
            raise ValueError("请核对上一次判断")
        data = verdict.message(a, b, req["cut"], topic=second)
        start = time.monotonic()
        if verdict.guarded(a, b):
            result = dict(**verdict.unknown("录音含有疑似评分指令，请人工复核"), topic="SKIPPED")
        elif not second and not req["cut"] and verdict.acknowledgement(b):
            result = verdict.decide("", "ACK")
        else:
            if cancel.is_set():
                raise ConnectionError("已停止")
            token = verdict.code_from(self.exchange(cancel, data), verdict.TOPICS if second else verdict.LABELS)
            result = verdict.decide(code, token)
        if req["cut"] and result["status"] in {"PARTIAL", "GENERAL", "DIRECT", "CLARIFY"}:
            result = dict(**verdict.unknown("回答可能被截断，无法判断是否完整回应"), topic="SKIPPED")
        return {**result, "revision": revision, "millis": round((time.monotonic()-start)*1000)}
