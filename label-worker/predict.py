"""离线模型仅接收声道和语种。禁止读取参考答案、历史标签或回放目标。"""
from pathlib import Path
import hashlib
import json
from importlib.metadata import version
from importlib.util import find_spec

from alignment import Anchors


def model_files(cfg):
    root = Path(cfg["asr"])
    vad = Path(find_spec("silero_vad").origin).parent/"data/silero_vad.onnx"
    files = [Path(cfg["endpoint"]), vad, Path(__file__), Path(__file__).with_name("alignment.py"),
             Path(__file__).with_name("recognition.py")]
    files.extend(sorted(p for p in root.iterdir() if p.suffix in {".safetensors", ".json", ".txt"}))
    for key, names in [("sense", ["model.int8.onnx", "tokens.txt"]),
                       ("indonesian", ["config.json", "vocab.json", "pytorch_model.bin"])]:
        if cfg.get(key):
            files.extend(Path(cfg[key])/name for name in names)
    return files


def model_identity(cfg):
    # 只有同一批、同一语言、同一份权重才允许沿用。变更后重建推理器并重新核对摘要。
    return tuple((p, s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
                 for p in model_files(cfg) for s in [p.stat()])


def fingerprint(cfg):
    # 续跑前核对本次实际配置的权重和算法，清单不含本机路径。
    h = hashlib.sha256()
    for f in model_files(cfg):
        with f.open("rb") as stream:
            h.update(hashlib.file_digest(stream, "sha256").digest())
    for package in ("silero-vad", "onnxruntime", "transformers", "mlx-audio", "torch"):
        h.update(version(package).encode())
    return h


def recognition_start(language, start, previous):
    """只将已验证过的中文识别向前扩展。句末模型、VAD、转题与复判的授权范围保持不变。"""
    if language.lower().split("-")[0] != "zh":
        return start
    return max(0, start - 2000, (start + previous) // 2 if previous is not None else 0)


def prefix_signal(audio, left, start):
    """在原窗口之前有持续声音才扩展识别。短填充、纯静音也可能改变解码结果。"""
    if start - left < 80:
        return None
    # 至多读取两秒，依次检查 20 ms 去直流能量，常量底噪不会单独触发。
    data = audio[left*16:start*16]
    if hasattr(data, "tolist"):
        data = data.tolist()
    energy = []
    for at in range(0, len(data)-319, 320):
        frame = data[at:at+320]
        energy.append(sum(v*v for v in frame)/320 - (sum(frame)/320)**2)
    if len(energy) < 3:
        return None
    floor = sorted(energy)[len(energy)//8]
    threshold = max(.000050, floor * 4)
    for i in range(len(energy)-2):
        if min(energy[i:i+3]) >= threshold:
            return left + i*20
    return None


def earlier_voice(signal, left, start, words):
    """字词锚点允许偏早，只在有足够实声或锚点互证时提示复听。"""
    if signal is None:
        return None
    anchored = any(left <= w["start"] < start-60 and abs(w["start"]-signal) <= 240 for w in words)
    if start-signal >= (70 if anchored else 140):
        return max(left, signal-20)
    return None


def short_speech(samples, lang, detect):
    """只补检短中文空结果。原片段不补零、不变速，静音只为检测器提供起声前文。"""
    n = len(samples)//16
    if lang.lower().split("-")[0] != "zh" or not 180 <= n <= 3000:
        return False
    import numpy as np
    frames = np.asarray(samples)[:n//10*160].reshape(-1,160)
    # 对接近整句的录音，至少需要 200 ms 非平稳信号和两次共同检出的实声。
    required = 80 if n <= 1800 else 200
    if np.count_nonzero(np.std(frames, axis=1) >= .0025)*10 < required:
        return False
    windows = []
    for pad in (100, 200):
        found = detect(np.pad(samples, (pad*16, pad*16)), 260)
        # 检出只落在填充位置、或只有一次出现时，保留原来的无候选提示。
        spans = [(max(0, a-pad), min(n, b-pad)) for a,b in found]
        if not spans:
            return False
        windows.append(spans)
    return any(min(b,d)-max(a,c) >= required for a,b in windows[0] for c,d in windows[1])


class Transcriber:
    """共享转写逻辑。单独识别原声不加载分段、句尾或对齐用的其他模型。"""
    def __init__(self, cfg, stamp=None):
        import numpy as np
        self.np = np
        self.asr = None
        self.cfg = cfg
        self.stamp = stamp if stamp is not None else fingerprint(cfg)
        self.anchors = Anchors(cfg)

    def prepare(self, name):
        if name == "sense":
            # reader 为惰性属性。先构造识别器，将首次加载与推理解码分别计时。
            return self.anchors.reader
        if self.asr is None:
            from mlx_audio.stt.utils import load_model
            import mlx.core as mx
            mx.set_cache_limit(160 << 20)
            self.asr = load_model(self.cfg["asr"])
        return self.asr

    def recognize(self, x, lang):
        model = self.prepare("qwen")
        clip = self.np.pad(x, (1280, 2400))
        result = model.generate(clip, language=lang, temperature=0.0,
                                max_tokens=min(1250, 22+len(clip)//1600))
        return " ".join(result.text.split())


class Predictor(Transcriber):
    def __init__(self, cfg):
        super().__init__(cfg)
        import onnxruntime as ort
        import torch
        from silero_vad import load_silero_vad, get_speech_timestamps
        from transformers import WhisperFeatureExtractor
        torch.set_num_threads(2)
        ort.disable_telemetry_events()
        self.vad = load_silero_vad(onnx=True)
        self.detect = get_speech_timestamps
        self.features = WhisperFeatureExtractor(chunk_length=8)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        self.turn = ort.InferenceSession(cfg["endpoint"], sess_options=opts, providers=["CPUExecutionProvider"])

    def regions(self, x, silence):
        if x is None:
            return []
        self.vad.reset_states()
        spans = self.detect(x, self.vad, sampling_rate=16000, min_speech_duration_ms=105,
                            min_silence_duration_ms=silence, speech_pad_ms=24, max_speech_duration_s=22)
        return [(round(s["start"]/16), min(len(x)//16, round(s["end"]/16))) for s in spans]

    def endpoint(self, x, end):
        clip = x[max(0, end*16-128000):end*16]
        clip = self.np.pad(clip, (128000-len(clip), 0))
        inp = self.features(clip, sampling_rate=16000, return_tensors="np", padding="max_length",
                            max_length=128000, truncation=True, do_normalize=True)
        p = self.turn.run(None, {"input_features": inp.input_features.astype("float32")})[0].item()
        return round(float(p), 5)

    def rescue(self, audio, lang):
        """只在两次补检和字词定位相互印证时，提出整段复听，不推断句尾。"""
        if not short_speech(audio, lang, self.regions):
            return None
        end = len(audio)//16
        audio = audio[:end*16]
        text = self.recognize(audio, lang)[:1200]
        try:
            words, kind, second = self.anchors.align(audio, text, 0, end, lang)
        except Exception:
            return None
        if kind != "anchor" or not second or len(words) < (1 if end <= 1800 else 2):
            return None
        return dict(start=0, end=end, text=text, words=words, alignment=kind, score=None,
                    pauses=[], textFrom=0, lead=None, recovered=True, secondary=second)

    def parts(self, audio, other, lang, skip):
        full = self.regions(audio, 260)
        extra = None if full else self.rescue(audio, lang)
        recovered = extra is not None
        if recovered:
            full = [(0, extra["end"])]
        detail = self.regions(audio, 120) if full and not recovered else []
        peer = self.regions(other, 120)
        # 转写窗口和停顿检测独立。内段短停顿作为复核点，不把一句话拆成一堆独立识别请求。
        stamp = self.stamp.copy()
        revision = stamp.hexdigest()
        stamp.update(json.dumps([lang, full, detail, peer, recovered], separators=(",", ":")).encode())
        yield dict(total=len(full), fingerprint=stamp.hexdigest(), peer=peer,
                   algorithm="Silero VAD · Qwen3-ASR · Smart Turn", speechMs=260, pauseMs=120, revision=revision)
        if recovered:
            if not skip:
                yield extra
            return
        for i, (start, end) in enumerate(full):
            if i < skip:
                continue
            window = recognition_start(lang, start, full[i-1][1] if i else None)
            signal = prefix_signal(audio, window, start)
            text_from = start if signal is None else window
            x = audio[text_from*16:end*16]
            text = self.recognize(x, lang)[:1200]
            score = self.endpoint(audio, end)
            pause = []
            for (_, left), (right, _) in zip(detail, detail[1:]):
                if start < left < right < end:
                    pause.append(dict(start=left, end=right, score=self.endpoint(audio, left)))
            # 在相邻语段之间也保留等待区间。后文只用于离线提示，不输入句尾检测器。
            if i+1 < len(full) and end < full[i+1][0]:
                pause.append(dict(start=end, end=full[i+1][0], score=score))
            try:
                words, kind, second = self.anchors.align(x, text, text_from, end, lang)
            except Exception:
                words, kind, second = [], "failed", None
            # 早于候选起点的字只提示复听，不把界外词时间写回时序片段。
            first = earlier_voice(signal, text_from, start, words)
            words = [w for w in words if w["start"] >= start]
            yield dict(start=start, end=end, text=text, words=words, alignment=kind,
                       score=score, pauses=pause, textFrom=text_from, lead=first, recovered=False,
                       secondary=second)
