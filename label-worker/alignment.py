"""把本机识别结果对齐到原声。缺少声学支持时保留缺口，不按字数均分。"""
from difflib import SequenceMatcher
from functools import cached_property
import json
from pathlib import Path
import unicodedata


def canonical(value):
    return "".join(c for c in unicodedata.normalize("NFKC", value).casefold() if c.isalnum())


def token_windows(text, tokens, times, start, end):
    """只取与主转写匹配的发射时间。右端是有上限的试听窗口，并非真实词尾。"""
    parts, tokens_at = [], []
    for token, stamp in zip(tokens, times):
        word = canonical(token)
        if word and not token.startswith("<"):
            parts.append((word, start + round(stamp * 1000)))
            tokens_at.extend([len(parts)-1] * len(word))
    heard = "".join(p[0] for p in parts)
    target = canonical(text)
    offsets = {}
    for i, j, size in SequenceMatcher(None, heard, target, autojunk=False).get_matching_blocks():
        for n in range(size):
            offsets.setdefault(tokens_at[i+n], []).append(j+n)
    result = []
    for i, (word, left) in enumerate(parts):
        selected = offsets.get(i, [])
        if len(selected) != len(word) or selected[-1] - selected[0] != len(word)-1:
            continue
        right = min(end, left+320, parts[i+1][1] if i+1 < len(parts) else end)
        if start <= left < right and (not result or left >= result[-1]["end"]):
            result.append(dict(word=target[selected[0]:selected[-1]+1], start=left, end=right))
    return result


class Anchors:
    def __init__(self, config):
        self.cfg = config

    @cached_property
    def reader(self):
        import sherpa_onnx
        root = Path(self.cfg["sense"])
        return sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=str(root/"model.int8.onnx"), tokens=str(root/"tokens.txt"),
            num_threads=1, provider="cpu", language="auto", use_itn=False)

    @cached_property
    def indonesian(self):
        from transformers import Wav2Vec2ForCTC, Wav2Vec2Config
        root = Path(self.cfg["indonesian"])
        vocab = json.loads((root/"vocab.json").read_text())
        cfg = Wav2Vec2Config.from_json_file(str(root/"config.json"))
        model = Wav2Vec2ForCTC.from_pretrained(str(root/"pytorch_model.bin"), config=cfg,
                                              local_files_only=True, weights_only=True)
        return model.eval(), vocab, cfg.pad_token_id

    def decode(self, x):
        stream = self.reader.create_stream()
        stream.accept_waveform(16000, x)
        self.reader.decode_stream(stream)
        return stream.result

    def align(self, x, text, start, end, lang):
        if lang == "id" and self.cfg.get("indonesian"):
            return forced_words(x, text, start, end, *self.indonesian), "ctc", None
        if lang in ("zh", "en", "ja", "ko", "yue") and self.cfg.get("sense"):
            r = self.decode(x)
            # 复用同一次对齐得到的文本，不为对照另启一次识别。没有文本时保留可用的定位。
            other = " ".join((getattr(r, "text", "") or "").split())[:1200]
            return token_windows(text, r.tokens, r.timestamps, start, end), "anchor", other or None
        return [], "none", None


def forced_words(x, text, start, end, model, vocab, blank):
    """沿 CTC 最优路径取词首尾，重复字符之间必须经过空白状态。"""
    import numpy as np
    import torch
    targets, ranges = [], []
    for part in text.split():
        word = canonical(part)
        if not word:
            continue
        if not all(c in vocab for c in word):
            return []
        if targets:
            targets.append(vocab["|"])
        ranges.append((part, len(targets), len(targets)+len(word)))
        targets.extend(vocab[c] for c in word)
    if not targets or len(targets) > len(x)//320:
        return []
    y = np.pad((x-x.mean())/np.sqrt(x.var()+1e-7), 2560).astype("float32")
    with torch.inference_mode():
        scores = model(input_values=torch.from_numpy(y[None, :])).logits[0].float().log_softmax(-1).numpy()
    scores = scores[8:8+(len(x)+319)//320]
    path = ctc_path(scores, targets, blank)
    if path is None:
        return []
    out = []
    for word, a, b in ranges:
        begin, finish = start+20*path[a][0], min(end, start+20*(path[b-1][-1]+1))
        if begin < finish:
            out.append(dict(word=word, start=begin, end=finish))
    return out


def ctc_path(scores, targets, blank):
    import numpy as np
    states = np.full(2*len(targets)+1, blank, dtype='int32')
    states[1::2] = targets
    prev = np.full(len(states), -np.inf)
    prev[0] = 0
    trace = np.zeros((len(scores), len(states)), dtype='uint8')
    allow = np.zeros(len(states), dtype=bool)
    allow[2:] = (states[2:] != states[:-2]) & (states[2:] != blank)
    for t, row in enumerate(scores):
        one = np.concatenate(([-np.inf], prev[:-1]))
        two = np.where(allow, np.roll(prev, 2), -np.inf)
        moves = np.stack((prev, one, two))
        trace[t] = moves.argmax(0)
        prev = moves.max(0) + row[states]
    k = len(states)-2+int(prev[-1] > prev[-2])
    if not np.isfinite(prev[k]):
        return None
    cells = [[] for _ in targets]
    for t in range(len(scores)-1, -1, -1):
        if k % 2:
            cells[k//2].append(t)
        k -= int(trace[t, k])
    return [r[::-1] for r in cells] if all(cells) and k == 0 else None
