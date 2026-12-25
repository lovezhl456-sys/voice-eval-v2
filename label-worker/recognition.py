"""识别用例只读取已裁剪的客户原声。核对本机处理器和模型版本，不接收参考文字或指令。"""
from hashlib import sha256
from importlib.metadata import version
from importlib.util import find_spec
import re
import time

TYPES = {"qwen": ("mlx", "mlx"), "sense": ("sherpa_onnx", "sherpa-onnx"),
         "senseSplit": ("sherpa_onnx", "sherpa-onnx")}


def profiles(cfg, stamp=None):
    if stamp is None:
        from predict import fingerprint
        stamp = fingerprint(cfg)
    # 以当前完整的离线环境为基准，版本中不返回文件名和模型目录。
    base = sha256(stamp.digest())
    result = {}
    for name, (package, library) in TYPES.items():
        if (name != "qwen" and not cfg.get("sense")) or find_spec(package) is None:
            continue
        key = base.copy()
        key.update((name + "/" + version(library)).encode())
        result[name] = key.hexdigest()
    return result


def validate(req, main_size, other_size):
    if (set(req) != {"op", "model", "revision", "lang", "group", "more"} or req["op"] != "recognize"
            or not isinstance(req["model"], str) or req["model"] not in TYPES or not isinstance(req["more"], bool)
            or not re.fullmatch(r"[a-zA-Z-]{2,15}", req["lang"])
            or not re.fullmatch(r"[a-f0-9]{64}", req["revision"])
            or not re.fullmatch(r"[a-f0-9]{64}", req["group"])
            or other_size or not 32 <= main_size <= 120 * 32000 or main_size % 32):
        raise ValueError("原话识别请求超出范围")


def speech_windows(audio):
    """只移除长段数字静音，保留非零样点，弱声和底噪都不能作为静音处理。"""
    import numpy as np
    frames = np.asarray(audio).reshape(-1, 16)
    live = np.flatnonzero(np.any(frames != 0, axis=1))
    if not live.size:
        return []
    quiet, pad = 1200, 240
    first, last = int(live[0]), int(live[-1])+1
    left = first-pad if first >= quiet else 0
    right = last+pad if len(frames)-last >= quiet else len(frames)
    spans = []
    for i in np.flatnonzero(np.diff(live) > quiet):
        spans.append((left, int(live[i])+1+pad))
        left = int(live[i+1])-pad
    spans.append((left, right))
    return spans


def recognize(engine, req, audio):
    name = req["model"]
    current = profiles(engine.cfg, engine.stamp).get(name, "")
    if req["revision"] != current:
        return dict(revision=current, text="", millis=0)
    pending = time.perf_counter()
    engine.prepare("qwen" if name == "qwen" else "sense")
    begin = time.perf_counter()
    windows = []
    if name == "qwen":
        text = engine.recognize(audio, req["lang"])
    elif name == "senseSplit":
        spans = speech_windows(audio)
        windows = [dict(start=a, end=b) for a, b in spans]
        parts = [engine.anchors.decode(audio[a*16:b*16]).text or "" for a, b in spans]
        text = " ".join(" ".join(parts).split())
    else:
        result = engine.anchors.decode(audio)
        text = " ".join((result.text or "").split())
    if len(text) > 4000:
        raise ValueError("识别文字过长，请拆分录音")
    return dict(revision=current, text=text, windows=windows, loadMs=round((begin-pending)*1000),
                millis=round((time.perf_counter()-begin)*1000))
