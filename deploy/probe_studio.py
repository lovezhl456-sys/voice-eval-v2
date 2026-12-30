"""固定流程的可选本机适配器。只处理经确认的设计文字，端口和模型由部署人指定。"""
import argparse
import http.client
import json
import re
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


PROMPT = """你是中文电话拨测的文案编辑。把用户描述改写为纯主叫话术。
只返回一个 JSON 对象，字段严格如下。title 是短标题，observation 是简短的收音观察说明。
steps 是有序数组，每项仅有 text 和 gapMs。text 是主叫实际要说的一句话，gapMs 是这句之前固定的静默毫秒，
必须是 20 的非负整数倍且不超过 30000。保留用户明确的时长和否定词。
禁止输出地址、计划、命令、控制字段、条件分支或等待回复。不要使用 markdown。
observation 只能写观察指标名称，例如“首次有效声、双侧重叠”。禁止在任何字段中安排听到回应后才继续的动作，
不能写等待对方、等对方回答等表述。title 只能概括业务场景，不出现拨打、拨号。"""


def draft(goal, port, model):
    if not (port and model and isinstance(goal, str) and 0 < len(goal) <= 800):
        raise ValueError("未配置本机文字服务或描述无效")
    request = {"messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": goal}],
               "temperature": 0, "model": model, "stream": False, "max_tokens": 1400}
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=32)
    try:
        client.request("POST", "/v1/chat/completions", json.dumps(request).encode(),
                       {"Content-Type": "application/json"})
        response = client.getresponse()
        data = response.read(262145)
        if response.status != 200 or len(data) > 262144:
            raise ValueError("本机起草失败")
        text = json.loads(data)["choices"][0]["message"]["content"].strip()
        if text.startswith("\x60\x60\x60json\n") and text.endswith("\x60\x60\x60"):
            text = text[8:-3].strip()
        result = json.loads(text)
        if not isinstance(result, dict):
            raise ValueError("模型未返回流程对象")
        return json.dumps(result, ensure_ascii=False).encode()
    finally:
        client.close()


def synthesize(text, voice, speed):
    if not isinstance(text, str) or not 0 < len(text) <= 500 or "[[" in text or "]]" in text:
        raise ValueError("不支持的合成文字")
    if not re.fullmatch(r"[\w ()（）-]{1,60}", voice) or not 0.5 <= speed <= 2:
        raise ValueError("音色或语速无效")
    with tempfile.TemporaryDirectory(prefix="fixed-speech-") as tmp:
        file = Path(tmp) / "voice.wav"
        # 只向标准输入写入文案。音色来自本机已安装列表，输出到私有临时文件。
        subprocess.run(["/usr/bin/say", "-v", "Tingting" if voice == "default" else voice,
                        "-r", str(round(175 * speed)), "-o", str(file),
                        "--data-format=LEI16@16000", "--channels=1"], input=text.encode(),
                       check=True, timeout=25, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not 4096 < file.stat().st_size <= 16 * 1024 * 1024:
            raise ValueError("本机合成未产生可读声音")
        return file.read_bytes()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}" or self.headers.get("Origin"):
            self.send_error(403)
            return
        if self.path not in ("/draft", "/speech") or self.headers.get_content_type() != "application/json":
            self.send_error(400)
            return
        try:
            self.connection.settimeout(38)
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 16384 or self.headers.get("Transfer-Encoding"):
                raise ValueError
            data = json.loads(self.rfile.read(size))
            if self.path == "/draft":
                out = draft(data["goal"], self.server.text_port, self.server.model)
                kind = "application/json"
            else:
                out = synthesize(data["text"], data["voice"], data["speed"])
                kind = "audio/wav"
        except (ValueError, TypeError, KeyError, IndexError, OSError, http.client.HTTPException,
                AttributeError, subprocess.SubprocessError):
            self.send_error(502)
            return
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(out)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--text-port", type=int, help="仅使用已验证为离线的本机模型端口")
    parser.add_argument("--model")
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535 or (args.text_port and not 1024 <= args.text_port <= 65535):
        parser.error("请使用 1024 至 65535 的本机端口")
    if args.port == args.text_port or bool(args.text_port) != bool(args.model):
        parser.error("请同时提供模型名与独立的本机文字端口，或同时省略")
    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.text_port = args.text_port
        server.model = args.model
        server.serve_forever()
