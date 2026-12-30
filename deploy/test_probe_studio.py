"""仅模拟回环 API，不请求语音、模型或外部网络。"""
import json
import unittest
from unittest.mock import patch
import probe_studio as studio


class LocalAdapterTests(unittest.TestCase):
    def test_missing_or_invalid_configuration(self):
        with self.assertRaises(ValueError):
            studio.draft("草稿", None, None)
        for text, voice, speed in [("[[skip]]", "default", 1), ("测试", "a/b", 1),
                                   ("测试", "default", 3), ("", "default", 1)]:
            with self.assertRaises(ValueError):
                studio.synthesize(text, voice, speed)

    @patch("probe_studio.http.client.HTTPConnection")
    def test_draft_transport(self, new_connection):
        connection = new_connection.return_value
        response = connection.getresponse.return_value
        suggested = {"title": "改期", "steps": [{"text": "可以改到下午吗", "gapMs": 5000}]}
        response.status = 200
        response.read.return_value = json.dumps({"choices": [{"message": {
            "content": json.dumps(suggested)}}]}).encode()
        self.assertEqual(json.loads(studio.draft("预约", 18000, "local")), suggested)
        new_connection.assert_called_once_with("127.0.0.1", 18000, timeout=32)
        data = json.loads(connection.request.call_args.args[2])
        self.assertEqual(data["messages"][1], {"role": "user", "content": "预约"})
        connection.close.assert_called_once()
        response.status = 502
        with self.assertRaises(ValueError):
            studio.draft("预约", 18000, "local")
        self.assertEqual(connection.close.call_count, 2)
