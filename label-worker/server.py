"""仅监听本机私有 Unix 套接字。每份录音使用一个进程，用完释放内存。"""
import json
import os
from pathlib import Path
import select
import socket
import struct
import subprocess
import sys


def settings(file):
    p = Path(file)
    if p.is_symlink() or p.stat().st_uid != os.getuid() or p.stat().st_mode & 0o022:
        raise ValueError("标注配置只能由启动账户修改")
    cfg = json.loads(p.read_text())
    for name in ("asr", "endpoint", "sense", "indonesian"):
        if name in ("sense", "indonesian") and not cfg.get(name):
            continue
        if not Path(cfg[name]).is_absolute() or not Path(cfg[name]).exists():
            raise ValueError("请核对离线权重")
    if not (Path(cfg["asr"])/"model.safetensors").is_file() or not Path(cfg["endpoint"]).is_file():
        raise ValueError("本机转写或句尾模型文件缺失")
    return cfg


def process(conn, cfg):
    import numpy as np
    from predict import Predictor
    with conn.makefile("rb") as stream:
        head, a, b = struct.unpack(">III", stream.read(12))
        if not 0 < head < 4096 or not 640 <= a <= 48000000 or a % 2 or b not in (0, a):
            raise ValueError
        req = json.loads(stream.read(head))
        def take(n):
            data = stream.read(n)
            if len(data) != n:
                raise EOFError
            return np.frombuffer(data, "<i2").astype("float32") / 32768
        main = take(a)
        other = take(b) if b else None
        for part in Predictor(cfg).parts(main, other, req["lang"], req["skip"]):
            msg = json.dumps(part, separators=(",", ":"), allow_nan=False).encode()
            conn.sendall(struct.pack(">I", len(msg)) + msg)


def serve(path, config, parent):
    settings(config)
    sock = Path(path)
    if sock.parent.stat().st_mode & 0o077 or sock.parent.stat().st_uid != os.getuid():
        raise ValueError("请使用仅本账户可访问的套接字目录")
    with socket.socket(socket.AF_UNIX) as server:
        server.bind(path)
        server.listen(1)
        server.settimeout(1.0)
        try:
            while os.getppid() == parent:
                try:
                    client, _ = server.accept()
                except socket.timeout:
                    continue
                with client:
                    fd = client.fileno()
                    # 不读取命令或路径参数。子进程只会运行本目录的固定入口。
                    with subprocess.Popen([sys.executable, "-B", "-s", "-E", str(Path(__file__).resolve()),
                                           "predict", config, str(fd)], pass_fds=(fd,)) as child:
                        while child.poll() is None:
                            try:
                                closed = (select.select([client], [], [], .3)[0] and
                                          not client.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT))
                            except BlockingIOError:
                                closed = False
                            except ConnectionError:
                                closed = True
                            if os.getppid() != parent or closed:
                                try:
                                    child.wait(1.5)
                                    break
                                except subprocess.TimeoutExpired:
                                    child.terminate()
                                try:
                                    child.wait(3)
                                except subprocess.TimeoutExpired:
                                    child.kill()
                                break
                            try:
                                child.wait(.2)
                            except subprocess.TimeoutExpired:
                                pass
        finally:
            sock.unlink(missing_ok=True)
            try:
                sock.parent.rmdir()
            except OSError:
                pass


if __name__ == "__main__":
    os.umask(0o077)
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
                      TOKENIZERS_PARALLELISM="false", OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1")
    try:
        _, mode, config, arg = sys.argv
        if mode == "predict":
            with socket.socket(fileno=int(arg)) as connection:
                process(connection, settings(config))
        else:
            serve(mode, config, int(arg))
    except Exception as error:
        print("本机预标进程中断 · "+type(error).__name__, file=sys.stderr)
        sys.exit(1)
