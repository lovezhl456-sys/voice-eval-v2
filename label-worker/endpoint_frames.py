"""离线判停扫描。只在本机，对每个观察点截断客户音轨，不读取助手轨或复核答案。"""
import hashlib
import io
import math
import wave


def sample_window(sample, kind, origin, end, audio, predict, step=50):
    """坐标使用毫秒，客户实际续说的首个采样不得出现在停顿窗口中。"""
    if kind not in {"pause", "end"} or step not in {10, 20, 25, 50, 100}:
        raise ValueError("窗口类型或步长无效")
    if not all(type(x) is int for x in (origin, end)) or not 0 <= origin < end <= len(audio) // 16:
        raise ValueError("窗口超出实际音轨")
    frames = []
    stop = min(3000, end-origin-(kind == "pause"))
    for elapsed in range(step, stop+1, step):
        at = origin + elapsed
        # 可用时间按音频进度定义，不把 CPU 推理时间计入响应延迟。
        value = float(predict(audio[:at*16], at))
        if not math.isfinite(value) or not 0 <= value <= 1:
            raise ValueError("无效的判停分数")
        frames.append([elapsed, elapsed, value])
    if not frames:
        raise ValueError("没有完整采样点")
    return dict(sample=sample, kind=kind, originMs=origin, frames=frames)


def sample_batch(manifest, read_caller, predictor, detector, step=50):
    rows = []
    seen = set()
    for row in manifest["rows"]:
        key = (row["sample"], row["kind"], row["originMs"])
        if key in seen:
            raise ValueError("窗口重复")
        seen.add(key)
        data = read_caller(row["caller"])
        if hashlib.sha256(data).hexdigest() != row["sha256"]:
            raise ValueError("客户录音有变化，请先核对清单")
        with wave.open(io.BytesIO(data)) as stream:
            if (stream.getnchannels(), stream.getsampwidth(), stream.getframerate()) != (1, 2, 16000):
                raise ValueError("需要 16 kHz 单声道 PCM16 录音")
            raw = stream.readframes(stream.getnframes())
        x = predictor.np.frombuffer(raw, dtype="<i2").astype("float32") / 32768
        rows.append(sample_window(*key, row["endMs"], x, predictor.endpoint, step))
    return dict(version=1, job=manifest["job"], detector=detector, causal=True, stepMs=step, rows=rows)
