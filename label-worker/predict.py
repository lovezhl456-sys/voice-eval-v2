"""离线模型仅接收声道和语种。禁止读取参考答案、历史标签或回放目标。"""
from pathlib import Path
import hashlib
import json
from importlib.metadata import version
from importlib.util import find_spec

from alignment import Anchors


def fingerprint(cfg):
    # 续跑前核对本次实际配置的权重和算法，清单不含本机路径。
    root = Path(cfg["asr"])
    vad = Path(find_spec("silero_vad").origin).parent/"data/silero_vad.onnx"
    files = [Path(cfg["endpoint"]), vad, Path(__file__), Path(__file__).with_name("alignment.py")]
    files.extend(sorted(p for p in root.iterdir() if p.suffix in {".safetensors", ".json", ".txt"}))
    for key, names in [("sense", ["model.int8.onnx", "tokens.txt"]),
                       ("indonesian", ["config.json", "vocab.json", "pytorch_model.bin"])]:
        if cfg.get(key):
            files.extend(Path(cfg[key])/name for name in names)
    h = hashlib.sha256()
    for f in files:
        with f.open("rb") as stream:
            h.update(hashlib.file_digest(stream, "sha256").digest())
    for package in ("silero-vad", "onnxruntime", "transformers", "mlx-audio", "torch"):
        h.update(version(package).encode())
    return h


class Predictor:
    def __init__(self, cfg):
        import numpy as np
        import onnxruntime as ort
        import torch
        from silero_vad import load_silero_vad, get_speech_timestamps
        from transformers import WhisperFeatureExtractor
        torch.set_num_threads(2)
        ort.disable_telemetry_events()
        self.np = np
        self.vad = load_silero_vad(onnx=True)
        self.detect = get_speech_timestamps
        self.features = WhisperFeatureExtractor(chunk_length=8)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        self.turn = ort.InferenceSession(cfg["endpoint"], sess_options=opts, providers=["CPUExecutionProvider"])
        self.asr = None
        self.cfg = cfg
        self.anchors = Anchors(cfg)

    def regions(self, x, silence):
        if x is None:
            return []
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

    def recognize(self, x, lang):
        if self.asr is None:
            from mlx_audio.stt.utils import load_model
            import mlx.core as mx
            mx.set_cache_limit(160 << 20)
            self.asr = load_model(self.cfg["asr"])
        clip = self.np.pad(x, (1280, 2400))
        result = self.asr.generate(clip, language=lang, temperature=0.0,
                                   max_tokens=min(280, 22+len(clip)//1600))
        return " ".join(result.text.split())[:1200]

    def parts(self, audio, other, lang, skip):
        full = self.regions(audio, 260)
        detail = self.regions(audio, 120)
        peer = self.regions(other, 120)
        # 转写窗口和停顿检测独立。内段短停顿作为复核点，不把一句话拆成一堆独立识别请求。
        stamp = fingerprint(self.cfg)
        revision = stamp.hexdigest()
        stamp.update(json.dumps([lang, full, detail, peer], separators=(",", ":")).encode())
        yield dict(total=len(full), fingerprint=stamp.hexdigest(), peer=peer,
                   algorithm="Silero VAD · Qwen3-ASR · Smart Turn", speechMs=260, pauseMs=120, revision=revision)
        for i, (start, end) in enumerate(full):
            if i < skip:
                continue
            x = audio[start*16:end*16]
            text = self.recognize(x, lang)
            score = self.endpoint(audio, end)
            pause = []
            for (_, left), (right, _) in zip(detail, detail[1:]):
                if start < left < right < end:
                    pause.append(dict(start=left, end=right, score=self.endpoint(audio, left)))
            # 在相邻语段之间也保留等待区间。后文只用于离线提示，不输入句尾检测器。
            if i+1 < len(full) and end < full[i+1][0]:
                pause.append(dict(start=end, end=full[i+1][0], score=score))
            try:
                words, kind = self.anchors.align(x, text, start, end, lang)
            except Exception:
                words, kind = [], "failed"
            yield dict(start=start, end=end, text=text, words=words, alignment=kind,
                       score=score, pauses=pause)
