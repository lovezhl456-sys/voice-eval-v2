"""没有模型权重也能运行的边界测试。"""
from importlib.util import find_spec
import unittest

from alignment import token_windows, ctc_path


class AlignmentTest(unittest.TestCase):
    def test_keep_only_known_words_and_bound_the_listening_window(self):
        got = token_windows("一、二三", ["<lang>", "一", "呀", "三"], [0, .05, .13, .6], 100, 1200)
        self.assertEqual(got, [
            {"word": "一", "start": 150, "end": 230},
            {"word": "三", "start": 700, "end": 1020},
        ])

    def test_no_guessed_start_for_unknown_or_partially_matched_tokens(self):
        self.assertEqual(token_windows("abcd", ["aX", "<noise>"], [.1, .2], 0, 300), [])
        self.assertEqual(token_windows("你好", ["你", "好"], [], 0, 200), [])
        self.assertEqual(token_windows("客户", ["客户"], [.5], 110, 410), [])

    def test_cannot_exceed_the_utterance(self):
        self.assertEqual(token_windows("HELLO!", ["▁hello"], [.1], 300, 440),
                         [{"word": "hello", "start": 400, "end": 440}])

    @unittest.skipUnless(find_spec("numpy"), "CTC 路径测试需要本机 numpy")
    def test_repeat_requires_a_blank_frame(self):
        import numpy as np
        scores = np.array([[-5., 0.], [0., -5.], [-5., 0.]])
        self.assertEqual(ctc_path(scores, [1, 1], 0), [[0], [2]])
        self.assertIsNone(ctc_path(scores[:2], [1, 1], 0))
