"""可在没有模型和 GPU 的构建环境验证窗口边界、复用与隔离。"""
from hashlib import sha256
from unittest import TestCase
from unittest.mock import patch
from types import SimpleNamespace
from predict import Predictor, recognition_start, earlier_voice, prefix_signal, short_speech
from server import Batch


class Windows(TestCase):
    def test_recover_only_verifiable_short_speech(self):
        try:
            import numpy as np
        except ImportError:
            self.skipTest("未配置本机模型依赖")
        x = np.tile(np.array([-.06, .06], dtype="f"), 4000)
        calls = []
        def spans(w, gap):
            t = (len(w)-len(x))//32
            calls.append((t, gap))
            return [(t+20, t+340)]
        self.assertFalse(short_speech(x, "en", spans))
        self.assertFalse(short_speech(x[:2000], "zh", spans))
        self.assertFalse(short_speech(np.zeros_like(x), "zh", spans))
        self.assertFalse(short_speech(np.full_like(x, .08), "zh", spans))
        self.assertFalse(short_speech(x, "zh", lambda *_: [(0, 150)]))
        self.assertFalse(calls)
        self.assertTrue(short_speech(x, "zh-CN", spans))
        self.assertEqual([(100,260),(200,260)], calls)
        longer = np.tile(x, 6)
        self.assertTrue(short_speech(longer, "zh", lambda *_: [(200, 580)]))
        self.assertFalse(short_speech(longer, "zh", lambda *_: [(200, 400)]))
        self.assertFalse(short_speech(np.tile(x, 7), "zh", spans))
        self.assertFalse(short_speech(longer, "zh", lambda *_: [(3210, 3380)]))

    def test_rescue_requires_located_words_and_does_not_double_decode(self):
        p = Predictor.__new__(Predictor)
        p.stamp = sha256(b"rescue")
        p.regions = lambda *_: []
        count = []
        p.recognize = lambda x, lang: count.append(len(x)) or "啊对"
        words = [dict(start=5, end=70, word="啊")]
        p.anchors = SimpleNamespace(align=lambda *_: (words, "anchor", "啊对"))
        with patch("predict.short_speech", return_value=True):
            x = [0.0]*32000
            self.assertEqual(list(p.parts(x, None, "zh", 0))[0]["total"], 0)
            words.append(dict(start=100, end=250, word="对"))
            meta, row = p.parts(x, None, "zh", 0)
            self.assertEqual(meta["total"], 1)
            self.assertIsNone(row["score"])
            self.assertEqual((row["start"], row["end"]), (0, 2000))
            self.assertTrue(row["recovered"])
            self.assertEqual(count, [32000, 32000])
            self.assertEqual(list(p.parts(x, None, "zh", 1)), [meta])
            p.anchors = SimpleNamespace(align=lambda *_: ([], "none", None))
            self.assertEqual(list(p.parts(x, None, "zh", 0))[0]["total"], 0)

    def test_language_and_previous_utterance(self):
        self.assertEqual(0, recognition_start("zh", 1896, None))
        self.assertEqual(8420, recognition_start("zh-CN", 10420, 4200))
        self.assertEqual(3900, recognition_start("zh", 4010, 3790))
        self.assertEqual(10420, recognition_start("id", 10420, 4200))
        self.assertEqual(10420, recognition_start("en", 10420, None))

    def test_internal_pause_does_not_replace_recognition_start(self):
        p = Predictor.__new__(Predictor)
        p.stamp = sha256(b"fixed")
        p.regions = lambda x, silence: [] if x is None else (
            [(800, 1800), (2100, 3000)] if silence == 260 else
            [(800, 1100), (1270, 1800), (2100, 3000)])
        lengths = []
        p.recognize = lambda x, lang: lengths.append(len(x)//16) or "哦知道"
        p.endpoint = lambda audio, end: float(end)/10000
        p.anchors = SimpleNamespace(align=lambda x, text, left, end, lang: (
            [dict(start=left+10, end=left+90, word="哦"),
             dict(start=end-200, end=end-90, word="道")], "anchor", "知道"))
        audio = [0.0]*(3000*16)
        for end in [800, 2100]:
            audio[(end-100)*16:end*16] = [-.04,.04]*800
        meta, a, b = list(p.parts(audio, None, "zh", 0))
        self.assertEqual([1800, 1050], lengths)
        self.assertEqual("知道", a["secondary"])
        self.assertEqual("哦知道", a["text"])
        self.assertEqual((0, 1950), (a["textFrom"], b["textFrom"]))
        self.assertEqual([1100, 1800], [x["start"] for x in a["pauses"]])
        self.assertEqual(.18, a["score"])
        self.assertEqual(.11, a["pauses"][0]["score"])
        self.assertIsNone(a["lead"])
        _, silent, tail = list(p.parts([0.0]*(3000*16), None, "zh", 0))
        self.assertEqual((800, 2100), (silent["textFrom"], tail["textFrom"]))
        self.assertEqual(["道"], [w["word"] for w in a["words"]])
        self.assertEqual([meta, b], list(p.parts(audio, None, "zh", 1)))
        self.assertEqual(p.stamp.hexdigest(), meta["revision"])

    def test_early_anchor_needs_sound_and_a_missed_word_can_be_unaligned(self):
        base = [0.0]*320
        live = [-.04,.04]*160
        self.assertIsNone(prefix_signal(base*100, 0, 2000))
        self.assertIsNone(prefix_signal(base*60+live+base*39, 0, 2000))
        self.assertIsNone(prefix_signal(live*100, 0, 2000))
        self.assertIsNone(prefix_signal(live, 0, 8))
        self.assertIsNone(earlier_voice(None, 0, 2000, [dict(start=1240)]))
        at = prefix_signal(base*60+live*40, 0, 2000)
        self.assertEqual(1180, earlier_voice(at, 0, 2000, []))
        at = prefix_signal(base*76+live*4, 0, 1600)
        self.assertEqual(1500, earlier_voice(at, 0, 1600, [dict(start=1500)]))
        self.assertIsNone(earlier_voice(at, 0, 1600, []))
        at = prefix_signal(base*90+live*10, 200, 2000)
        self.assertEqual(1780, earlier_voice(at, 200, 2000, []))

    @patch("server.settings", return_value={})
    @patch("predict.Predictor", side_effect=lambda _: object())
    @patch("predict.model_identity", return_value=("v1",))
    def test_no_reuse_across_groups_languages_or_weight_change(self, identity, factory, settings):
        batch = Batch()
        old = batch.obtain("c", "one", "zh")
        self.assertIs(old, batch.obtain("c", "one", "zh"))
        other = batch.obtain("c", "two", "zh")
        self.assertIsNot(old, other)
        lang = batch.obtain("c", "two", "id")
        self.assertIsNot(lang, other)
        identity.return_value = ("v2",)
        self.assertIsNot(lang, batch.obtain("c", "two", "id"))
        self.assertIsNot(batch.obtain("c", "", "id"), batch.obtain("c", "", "id"))
        self.assertEqual(6, factory.call_count)
