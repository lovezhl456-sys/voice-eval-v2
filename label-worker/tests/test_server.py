"""只检查离线服务的启动和退出，不加载模型。"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from server import settings


class WorkerTest(unittest.TestCase):
    def test_private_files_and_parent_exit(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            base = Path(directory)
            config = base / "profile.json"
            (base / "model.safetensors").touch()
            end = base / "endpoint.onnx"
            end.touch()
            config.write_text(json.dumps(dict(asr=str(base), endpoint=str(end))))
            config.chmod(0o666)
            with self.assertRaises(ValueError):
                settings(config)
            config.chmod(0o600)
            self.assertEqual(settings(config)["asr"], str(base))
            target = base / "engine" / "service.sock"
            target.parent.mkdir(mode=0o700)
            with subprocess.Popen([sys.executable, "-B", "server.py", str(target),
                                   str(config), str(os.getpid())]) as worker:
                try:
                    for _ in range(100):
                        if target.is_socket() or worker.poll() is not None:
                            break
                        time.sleep(.02)
                    self.assertTrue(target.is_socket())
                finally:
                    worker.terminate()
                    worker.wait(timeout=5)
            target.unlink(missing_ok=True)
            # 非父进程的编号不得维持监听。退出后清理自己的套接字。
            subprocess.run([sys.executable, "-B", "server.py", str(target), str(config), "0"],
                           check=True, timeout=5)
            self.assertFalse(target.exists())
            self.assertFalse(target.parent.exists())
