import unittest
from endpoint_frames import sample_window


class CausalScoreTest(unittest.TestCase):
    def test_only_prefix_and_no_resumed_voice(self):
        lengths = []

        def score(x, t):
            lengths.append(len(x))
            self.assertEqual(t*16, len(x))
            self.assertNotIn(2, x)
            return 0.6

        data = [1]*(200*16) + [2]*800
        item = sample_window("test", "pause", 50, 200, data, score)
        self.assertEqual(lengths, [1600, 2400])
        self.assertEqual(item["frames"], [[50, 50, 0.6], [100, 100, 0.6]])

    def test_terminal_window_and_invalid_evidence(self):
        data = [0]*3200
        self.assertEqual(len(sample_window("x","end",50,200,data,lambda *_: 0)["frames"]), 3)
        for origin, end, value in [(0,201,.2),(50,50,.3),(0,200,float("nan")),(0,200,-1)]:
            with self.assertRaises(ValueError):
                sample_window("x","end",origin,end,data,lambda *_: value)
