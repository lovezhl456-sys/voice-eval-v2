"""已有本地权重与推理程序。只用私有 Unix 套接字，程序、参数和文件均不由浏览器指定。"""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import time

import verdict


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(str(self.path))


def exchange(path, data=None):
    conn = UnixConnection(path, 2 if data is None else 55)
    try:
        if data is None:
            conn.request("GET", "/health")
        else:
            conn.request("POST", "/v1/chat/completions", json.dumps(data, ensure_ascii=False).encode(),
                         {"Content-Type": "application/json"})
        result = conn.getresponse()
        if result.status != 200:
            raise ConnectionError("推理进程尚未就绪")
        body = result.read(65537)
        if len(body) > 65536:
            raise ValueError("结果过长")
        return json.loads(body)
    finally:
        conn.close()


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
    def __init__(self, config, directory):
        self.path = Path(directory)/"model.sock"
        self.child = None
        self.identity = None
        self.config = Path(config)
        self.revision = None
        self.files = None

    def current(self):
        info = trusted(self.config)
        cfg = json.loads(self.config.read_text())
        paths = [Path(cfg[name]) for name in ("binary", "model")]
        identity = (info, *(trusted(p) for p in paths))
        if self.identity != identity:
            self.close()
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
            self.files = paths
            self.revision = hashlib.sha256("/".join(versions).encode()).hexdigest()
            self.identity = identity
        return self.revision

    def close(self):
        if self.child is not None:
            if self.child.poll() is None:
                self.child.terminate()
                try:
                    self.child.wait(3)
                except subprocess.TimeoutExpired:
                    self.child.kill()
                    self.child.wait()
            self.child = None
        self.path.unlink(missing_ok=True)

    def start(self, cancel):
        if self.child is not None and self.child.poll() is None:
            return
        self.close()
        binary, model = self.files
        args = [str(binary), "--model", str(model), "--host", str(self.path), "--offline",
                "--no-webui", "--no-slots", "--no-mmproj-auto", "--log-disable",
                "--ctx-size", "4096", "--parallel", "1", "--threads", "4",
                "--reasoning", "off", "--no-warmup", "--cache-ram", "0"]
        safe = {name: os.environ[name] for name in ("HOME", "TMPDIR", "LANG") if name in os.environ}
        self.child = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                      stderr=subprocess.DEVNULL, env={**safe, "PATH": "/usr/bin:/bin"})
        until = time.monotonic()+35
        while time.monotonic() < until and not cancel.is_set():
            if self.child.poll() is not None:
                break
            try:
                if self.path.is_socket() and exchange(self.path).get("status") == "ok":
                    return
            except OSError:
                pass
            cancel.wait(.08)
        raise ConnectionError("本机回答复核未就绪")

    def handle(self, req, cancel):
        revision = self.current()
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
            self.start(cancel)
            if cancel.is_set():
                raise ConnectionError("已停止")
            token = verdict.code_from(exchange(self.path, data), verdict.TOPICS if second else verdict.LABELS)
            result = verdict.decide(code, token)
        if req["cut"] and result["status"] in {"PARTIAL", "GENERAL", "DIRECT", "CLARIFY"}:
            result = dict(**verdict.unknown("回答可能被截断，无法判断是否完整回应"), topic="SKIPPED")
        if not req["more"] and result["status"] != "PENDING":
            self.close()
        return {**result, "revision": revision, "millis": round((time.monotonic()-start)*1000)}
