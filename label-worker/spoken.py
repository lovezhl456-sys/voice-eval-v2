"""已录双轨的离线核对。读取一段已核实的音轨，不接收题目、预期、原判或任何外部地址。"""
from hashlib import sha256
from pathlib import Path
import re

from alignment import token_windows
from recognition import profiles


def revision(versions):
    sense = versions.get("sense")
    if not sense:
        raise ValueError("未配置本机逐词定位")
    sign = sha256(Path(__file__).read_bytes())
    sign.update(sense.encode())
    return sign.hexdigest()


def validate(req, size, other):
    if (set(req) != {"op", "group", "revision", "lang", "more"} or req["op"] != "spoken"
            or type(req["more"]) is not bool or req["lang"] != "auto"
            or not all(isinstance(req[k], str) and re.fullmatch("[0-9a-f]{64}", req[k])
                       for k in ("group", "revision"))
            or other or size < 32 or size > 120 * 32000 or size % 32):
        raise ValueError("逐词定位请求不符合协议")


def transcribe(model, req, pcm):
    import numpy as np
    current = revision(profiles(model.cfg, model.stamp))
    if current != req["revision"]:
        raise ValueError("本机定位版本有变化")
    end = len(pcm) // 16
    words, fragments = [], []
    # 长录音按低能量位置分块；只补静音，不复制或分摊词的时间。
    left = 0
    while left < end:
        right = end
        if right-left > 28000:
            start = left + 21000
            energy = np.square(pcm[start*16:(left+28000)*16]).reshape(-1, 320).sum(axis=1)
            right = start + int(np.argmin(np.convolve(energy, np.ones(10), mode="valid")) + 5) * 20
        audio = np.pad(pcm[left*16:right*16], (0, 6400))
        if np.max(np.abs(audio)) > .0005:
            r = model.anchors.decode(audio)
            text = " ".join((r.text or "").split())
            words.extend(token_windows(text, r.tokens, r.timestamps, left, right))
            fragments.append(text)
        left = right
    text = " ".join(fragments)
    if len(text) > 4000 or len(words) > 3000:
        raise ValueError("语音内容过长，请分段核对")
    return dict(revision=current, text=text, words=words)
