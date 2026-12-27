"""仅监听本机私有 Unix 套接字。同批串行复用模型，取消或空闲时释放子进程。"""
import json
import os
from pathlib import Path
import select
import socket
import struct
import subprocess
import sys
import time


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


class Batch:
    """只保存当前批次使用的推理器，不保存原声、文字或上一份录音的状态。"""
    def __init__(self):
        self.identity = self.model = None
        self.profile_identity = self.versions = self.stamp = None

    def profiles(self, config):
        from predict import model_identity, fingerprint
        from recognition import profiles
        cfg = settings(config)
        identity = model_identity(cfg)
        if identity != self.profile_identity:
            self.stamp = fingerprint(cfg)
            self.versions = profiles(cfg, self.stamp)
            self.profile_identity = identity
        return self.versions

    def obtain(self, config, group, language, recognition_only=False):
        from predict import Predictor, Transcriber, model_identity
        cfg = settings(config)
        files = model_identity(cfg)
        identity = (group, language, recognition_only, files)
        if not group or self.identity != identity:
            self.model = None
            # 同一子进程内仅当配置、程序、模型文件身份均未变化，才能复用刚刚探测的摘要。
            stamp = self.stamp if self.profile_identity == files else None
            self.model = Transcriber(cfg, stamp) if recognition_only else Predictor(cfg)
            self.identity = identity
        return self.model


def process(conn, config, batch):
    import numpy as np
    def send(value):
        msg = json.dumps(value, separators=(",", ":"), allow_nan=False).encode()
        conn.sendall(struct.pack(">I", len(msg)) + msg)

    with conn.makefile("rb") as stream:
        head, a, b = struct.unpack(">III", stream.read(12))
        if not 0 < head < 4096:
            raise ValueError
        req = json.loads(stream.read(head))
        if req == {"op": "profiles"} and a == b == 0:
            send(batch.profiles(config))
            return True
        if req == {"op": "spoken-profile"} and a == b == 0:
            from spoken import revision
            send(dict(revision=revision(batch.profiles(config))))
            return True
        spoken = req.get("op") == "spoken"
        asr = req.get("op") == "recognize"
        if spoken:
            from spoken import validate, transcribe
            validate(req, a, b)
        elif asr:
            from recognition import validate, recognize
            validate(req, a, b)
        elif "op" in req or not 640 <= a <= 48000000 or a % 2 or b not in (0, a):
            raise ValueError
        group = req.get("group", "")
        if not isinstance(group, str) or len(group) > 80 or not isinstance(req["lang"], str):
            raise ValueError
        def take(n):
            data = stream.read(n)
            if len(data) != n:
                raise EOFError
            return np.frombuffer(data, "<i2").astype("float32") / 32768
        main = take(a)
        if spoken:
            engine = batch.obtain(config, group, req["lang"], recognition_only=True)
            send(transcribe(engine, req, main))
            return req["more"]
        if asr:
            engine = batch.obtain(config, group, req["lang"], recognition_only=True)
            result = recognize(engine, req, main)
            send(result)
            return req["more"] and result["revision"] == req["revision"]
        other = take(b) if b else None
        model = batch.obtain(config, group, req["lang"])
        for part in model.parts(main, other, req["lang"], req["skip"]):
            send(part)
        return bool(group) and req.get("more") is True


def run_batch(control, config):
    batch = Batch()
    # 限制常驻时间与规模。大批次轮换时仍逐条回传，续跑位置由服务端管理。
    for i in range(48):
        data, descriptors, _, _ = socket.recv_fds(control, 1, 1)
        if not data:
            return
        if data != b"P" or len(descriptors) != 1:
            raise ValueError
        with socket.socket(fileno=descriptors[0]) as conn:
            keep = process(conn, config, batch) and i < 47
        control.sendall(b"K" if keep else b"D")
        if not keep:
            return


class Worker:
    """父进程监管取消与回收。只向固定子进程传已接受的连接，不反序列化命令。"""
    def __init__(self, config):
        self.config = config
        self.child = self.control = None
        self.touched = 0

    def close(self):
        if self.child is None:
            return
        self.control.close()
        try:
            self.child.wait(.45)
        except subprocess.TimeoutExpired:
            self.child.terminate()
            try:
                self.child.wait(2)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.wait()
        self.control = self.child = None

    def dispatch(self, client, parent):
        if self.child is not None and self.child.poll() is not None:
            self.close()
        if self.child is None:
            self.control, end = socket.socketpair()
            with end:
                fd = end.fileno()
                self.child = subprocess.Popen([sys.executable, "-B", "-s", "-E", str(Path(__file__).resolve()),
                                               "batch", self.config, str(fd)], pass_fds=(fd,))
        try:
            socket.send_fds(self.control, [b"P"], [client.fileno()])
            while os.getppid() == parent:
                if select.select([self.control], [], [], .12)[0]:
                    if self.control.recv(1) == b"K":
                        self.touched = time.monotonic()
                        return
                    break
                try:
                    if not client.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT):
                        # 最后一段发完时，Java 有可能较回执早一步关闭连接。
                        if select.select([self.control], [], [], .18)[0] and self.control.recv(1) == b"K":
                            self.touched = time.monotonic()
                            return
                        break
                except BlockingIOError:
                    continue
        except (ConnectionError, OSError):
            pass
        self.close()


def serve(path, config, parent):
    settings(config)
    sock = Path(path)
    if sock.parent.stat().st_mode & 0o077 or sock.parent.stat().st_uid != os.getuid():
        raise ValueError("请使用仅本账户可访问的套接字目录")
    with socket.socket(socket.AF_UNIX) as server:
        server.bind(path)
        server.listen(1)
        server.settimeout(.5)
        worker = Worker(config)
        try:
            while os.getppid() == parent:
                try:
                    client, _ = server.accept()
                except socket.timeout:
                    if worker.child is not None and time.monotonic() - worker.touched > 3:
                        worker.close()
                    continue
                with client:
                    worker.dispatch(client, parent)
        finally:
            worker.close()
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
        if mode == "batch":
            with socket.socket(fileno=int(arg)) as connection:
                run_batch(connection, config)
        else:
            serve(mode, config, int(arg))
    except Exception as error:
        print("本机预标进程中断 · "+type(error).__name__, file=sys.stderr)
        sys.exit(1)
