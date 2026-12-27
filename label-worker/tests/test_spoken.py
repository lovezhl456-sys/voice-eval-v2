import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import spoken

try:
    import numpy as np
except ImportError:
    np = None


class SpeechEvidence(unittest.TestCase):
    def test_protocol_rejects_other_sources_and_unversioned_audio(self):
        request = dict(op="spoken", group="f"*64, revision="e"*64, more=True, lang="auto")
        spoken.validate(request, 32000, 0)
        for key, invalid in [("answer", "实播"), ("reference", "答案"), ("target", "待测目标"),
                             ("model", "其他"), ("more", 1), ("revision", "old"), ("lang", "zh")]:
            with self.assertRaises(ValueError):
                spoken.validate({**request, key: invalid}, 32000, 0)
        for length, second in [(32000, 2), (1, 0), (0, 0), (120*32000+32, 0)]:
            with self.assertRaises(ValueError):
                spoken.validate(request, length, second)
        with self.assertRaises(ValueError):
            spoken.revision({"qwen": "v1"})
        self.assertNotEqual(spoken.revision({"sense": "a"}), spoken.revision({"sense": "b"}))

    @unittest.skipUnless(np is not None, "需本机 NumPy")
    @patch("spoken.profiles", return_value={"sense": "offline"})
    def test_no_silence_or_future_attribution(self, _):
        model = SimpleNamespace(cfg={}, stamp=None, anchors=Mock())
        version = spoken.revision({"sense": "offline"})
        with self.assertRaises(ValueError):
            spoken.transcribe(model, {"revision": "old"}, np.ones(16000))
        silent = spoken.transcribe(model, {"revision": version}, np.zeros(16000))
        self.assertEqual(silent["words"], [])
        model.anchors.decode.assert_not_called()
        result = SimpleNamespace(text="五元", tokens=["五", "元"], timestamps=[.1, .4])
        model.anchors.decode.return_value = result
        with patch("spoken.token_windows", return_value=[]) as alignment:
            output = spoken.transcribe(model, {"revision": version}, np.ones(16000*55))
        self.assertEqual(output["revision"], version)
        spans = [x.args[-2:] for x in alignment.call_args_list]
        self.assertGreater(len(spans), 1)
        self.assertEqual((spans[0][0], spans[-1][1]), (0, 55000))
        self.assertTrue(all(a[1] == b[0] for a, b in zip(spans, spans[1:])))
        self.assertTrue(all(0 < end-start <= 28000 for start, end in spans))
