"""核对离线权重和版本。转写只交给固定的本机网关复核工作流。"""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import socket
import time

import verdict

WORKFLOW = "eval.judge.qwen3"
PROVIDER = "qwen-eval"
MODEL = "Qwen3-4B-Instruct-2507-Q4_K_M"
ENDPOINT = "/v1/chat/completions"


def binding(payload, hashes):
    matches = [r for r in payload["data"] if r.get("id") == WORKFLOW]
    if len(matches) != 1:
        raise ValueError("复核工作流未启用或不唯一")
    row = matches[0]
    version = row.get("revision")
    if (row.get("provider") != PROVIDER or row.get("upstream_model") != MODEL
            or row.get("endpoint") != ENDPOINT or row.get("external") is not False
            or (row.get("serverSha256"), row.get("weightsSha256")) != hashes
            or type(version) is not int or version <= 0):
        raise ValueError("请核对本机复核工作流的模型、服务与版本")
    return str(version)


def trusted(path):
    info = path.stat()
    if (not path.is_absolute() or path.is_symlink() or not path.is_file() or info.st_uid not in (0, os.getuid())
            or info.st_mode & 0o022):
        raise ValueError("请核对本机推理文件和权限")
    return info.st_dev, info.st_ino, info.st_size, info.st_ctime_ns, info.st_mtime_ns


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class Engine:
    def __init__(self, config):
        self.identity = None
        self.config = Path(config)
        self.active = None
        self.hashes = None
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
                    raise ConnectionError("本机复核工作流不可用")
                if data is not None:
                    expected = {"Workflow": WORKFLOW, "Model": MODEL, "Provider": PROVIDER, "Revision": self.version}
                    if any(result.getheader("X-Gateway-"+k) != v for k, v in expected.items()):
                        raise ValueError("本机复核回执与预期不符")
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
        cfg = json.loads(self.config.read_text())
        paths = [Path(cfg[name]) for name in ("binary", "model")]
        identity = (info, *(trusted(p) for p in paths))
        if self.identity != identity:
            if not os.access(paths[0], os.X_OK):
                raise ValueError("推理程序不可执行")
            verified = []
            for path, key in zip(paths, ("binaryHash", "modelHash")):
                if not re.fullmatch("[0-9a-f]{64}", cfg[key]) or digest(path) != cfg[key]:
                    raise ValueError("推理文件已变化，请核对版本")
                verified.append(cfg[key])
            if identity != (trusted(self.config), *(trusted(p) for p in paths)):
                raise ValueError("核对版本期间文件已修改")
            versions = [*verified, digest(Path(__file__)), digest(Path(verdict.__file__))]
            self.hashes = tuple(verified)
            self.revision = hashlib.sha256("/".join(versions).encode()).hexdigest()
            self.identity = identity
        self.version = binding(self.exchange(cancel), self.hashes)
        return hashlib.sha256((self.revision+"/"+self.version).encode()).hexdigest()

    def handle(self, req, cancel):
        revision = self.current(cancel)
        if req == {"op": "profile"}:
            return {"revision": revision}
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
