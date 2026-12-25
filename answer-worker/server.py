"""只接收本机两份转写。父进程退出、请求取消或空闲时回收模型。"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import select
import signal
import socket
import struct
import sys
import threading
import time

from engine import Engine, trusted


def packet(conn):
    with conn.makefile("rb") as stream:
        header = stream.read(12)
        if len(header) != 12:
            raise ValueError
        size, main, other = struct.unpack(">III", header)
        if not 0 < size <= 24000 or main or other:
            raise ValueError
        data = stream.read(size)
        if len(data) != size:
            raise ValueError
        return json.loads(data)


def response(client, value):
    raw = json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
    client.sendall(struct.pack(">I", len(raw))+raw)


def serve(sock, config, parent):
    path = Path(sock)
    directory = path.parent
    if (not path.is_absolute() or directory.is_symlink() or directory.stat().st_mode & 0o077
            or directory.stat().st_uid != os.getuid() or path.name != "answers.sock"):
        raise ValueError("请使用仅本账户可访问的套接字目录")
    trusted(Path(config))
    model = Engine(config, directory)
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())

    def alive():
        return os.getppid() == parent and not stop.is_set()

    with socket.socket(socket.AF_UNIX) as server, ThreadPoolExecutor(max_workers=1) as pool:
        server.bind(sock)
        server.listen(3)
        server.settimeout(.4)
        touched = time.monotonic()
        try:
            while alive():
                try:
                    client, _ = server.accept()
                except socket.timeout:
                    if model.child is not None and time.monotonic()-touched >= 8:
                        model.close()
                    continue
                with client:
                    client.settimeout(3)
                    cancel = threading.Event()
                    try:
                        req = packet(client)
                        pending = pool.submit(model.handle, req, cancel)
                        while not pending.done():
                            if not alive() or select.select([client], [], [], .05)[0]:
                                cancel.set()
                                child = model.child
                                if child is not None and child.poll() is None:
                                    child.terminate()
                                break
                        result = pending.result()
                        if not cancel.is_set() and alive():
                            response(client, result)
                        if isinstance(req, dict) and req.get("op") in ("check", "topic"):
                            touched = time.monotonic()
                    except Exception:
                        # 私有套接字上也不回传文件名、模型异常中的输入或堆栈。
                        model.close()
                        try:
                            response(client, {"revision": ""})
                        except OSError:
                            pass
        finally:
            model.close()
            path.unlink(missing_ok=True)
            try:
                directory.rmdir()
            except OSError:
                pass


if __name__ == "__main__":
    os.umask(0o077)
    try:
        serve(sys.argv[1], sys.argv[2], int(sys.argv[3]))
    except Exception:
        print("本机回答判断未就绪，请核对配置和进程状态", file=sys.stderr)
        sys.exit(1)
