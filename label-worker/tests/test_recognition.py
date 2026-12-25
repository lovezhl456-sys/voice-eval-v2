"""只验证本机识别协议与隔离。真实模型和识别质量在配有权重的实例另验。"""
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch
from server import Batch
from recognition import validate, recognize, speech_windows

REQUEST = dict(op="recognize", model="qwen", revision="a"*64, lang="zh", group="b"*64, more=False)


class Recognition(TestCase):
    def test_allow_list_does_not_include_answers_or_other_track(self):
        validate(REQUEST, 32000, 0)
        for key, value in [("reference", "答案"), ("title", "题号"), ("instruction", "提前说"),
                           ("model", "unknown"), ("group", "not a digest"), ("revision", "old"),
                           ("lang", "bad123"), ("more", 1)]:
            with self.assertRaises(ValueError):
                validate({**REQUEST, key: value}, 32000, 0)
        for size, other in [(0, 0), (32000, 32000), (32001, 0), (32000*120+32, 0)]:
            with self.assertRaises(ValueError):
                validate(REQUEST, size, other)

    def test_model_change_rejected_before_inference(self):
        engine = SimpleNamespace(cfg={}, stamp=None, prepare=Mock(), recognize=Mock(return_value="已核对"))
        with patch("recognition.profiles", return_value={"qwen": "c"*64}):
            self.assertEqual(recognize(engine, REQUEST, [1])["text"], "")
            engine.recognize.assert_not_called()
            engine.prepare.assert_not_called()
        with patch("recognition.profiles", return_value={"qwen": REQUEST["revision"]}):
            with patch("recognition.time.perf_counter", side_effect=[0, .06, .184]):
                result = recognize(engine, REQUEST, [1])
            self.assertEqual(result["text"], "已核对")
            self.assertEqual((result["loadMs"], result["millis"]), (60, 124))
            engine.prepare.assert_called_once_with("qwen")
            engine.recognize.assert_called_once_with([1], "zh")

    def test_profile_reused_only_with_unchanged_local_files(self):
        with patch("server.settings", return_value={}), patch("predict.fingerprint"), patch("recognition.profiles") as profiles, \
             patch("predict.model_identity", side_effect=[(1,), (1,), (2,)]):
            run = Batch()
            for _ in range(3):
                run.profiles("config")
            self.assertEqual(profiles.call_count, 2)

    @patch("server.settings", return_value={})
    @patch("predict.model_identity", return_value=("v1",))
    @patch("predict.Predictor")
    @patch("predict.Transcriber")
    def test_dedicated_reader_reuses_only_the_verified_stamp(self, reader, predictor, files, settings):
        batch = Batch()
        with patch("predict.fingerprint", return_value="stamp"), patch("recognition.profiles"):
            batch.profiles("config")
        for _ in range(2):
            batch.obtain("config", "g", "zh", recognition_only=True)
        reader.assert_called_once_with({}, "stamp")
        predictor.assert_not_called()
        files.return_value = ("v2",)
        batch.obtain("config", "g", "zh", recognition_only=True)
        reader.assert_called_with({}, None)
        batch.obtain("config", "g", "zh")
        predictor.assert_called_once_with({})

    @patch("recognition.profiles", return_value={"sense": "a"*64})
    def test_secondary_recognizer_load_before_decode(self, versions):
        engine = Mock()
        engine.anchors.decode.return_value.text = "  准备    好了"
        with patch("recognition.time.perf_counter", side_effect=[1, 1.123, 1.130]):
            result = recognize(engine, {**REQUEST, "model": "sense"}, [1])
        engine.prepare.assert_called_once_with("sense")
        self.assertEqual((result["text"], result["loadMs"], result["millis"]), ("准备 好了", 123, 7))
        engine.recognize.assert_not_called()

    def test_digital_silence_is_not_equivalent_to_weak_speech(self):
        try:
            import numpy as np
        except ImportError:
            self.skipTest("运行分段识别的数值测试需要本机引擎依赖")
        quiet = np.zeros(8000*16, dtype=np.float32)
        self.assertEqual(speech_windows(quiet), [])
        quiet[1199*16] = 1/32768
        quiet[2399*16] = -1/32768
        quiet[3600*16] = 1
        self.assertEqual(speech_windows(quiet), [(0, 2640), (3360, 3841)])
        quiet[4000*16:] = 1/32768
        self.assertEqual(speech_windows(quiet), [(0, 2640), (3360, 8000)])

    @patch("recognition.speech_windows", return_value=[(1, 2), (5, 7)])
    @patch("recognition.profiles", return_value={"senseSplit": "a"*64})
    def test_separate_windows_use_only_the_incoming_clip(self, versions, split):
        engine = Mock()
        engine.anchors.decode.side_effect = [SimpleNamespace(text=" 再见"), SimpleNamespace(text=" 等等")]
        audio = list(range(8*16))
        result = recognize(engine, {**REQUEST, "model": "senseSplit"}, audio)
        self.assertEqual(result["windows"], [dict(start=1, end=2), dict(start=5, end=7)])
        self.assertEqual(result["text"], "再见 等等")
        self.assertEqual([x.args[0] for x in engine.anchors.decode.call_args_list], [audio[16:32], audio[80:112]])
        engine.prepare.assert_called_once_with("sense")
        engine.recognize.assert_not_called()
