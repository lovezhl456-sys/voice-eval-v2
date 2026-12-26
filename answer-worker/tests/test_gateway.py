import http.client
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import patch

import engine
import verdict


class GatewayTest(unittest.TestCase):
    def test_binding_rejects_changed_or_external_service_before_transcript(self):
        row = dict(id=engine.WORKFLOW, provider=engine.PROVIDER, upstream_model=engine.MODEL, endpoint=engine.ENDPOINT,
                   external=False, revision=7, serverSha256="binary", weightsSha256="model")
        hashes = ("binary", "model")
        self.assertEqual(engine.binding({"data": [row]}, hashes), "7")
        for patch_ in [dict(id="other"), dict(provider="cloud"), dict(upstream_model="other"), dict(external=True),
                       dict(endpoint="/other"), dict(weightsSha256="other"), dict(serverSha256=None), dict(revision=True)]:
            with self.assertRaises(ValueError):
                engine.binding({"data": [{**row, **patch_}]}, hashes)
        for rows in ([], [row, row]):
            with self.assertRaises(ValueError):
                engine.binding({"data": rows}, hashes)

    def test_transcript_uses_only_pinned_workflow_and_never_retries(self):
        seen = []
        status = [200, 200, 409]

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                seen.append((self.path, self.headers, json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
                self.send_response(status.pop(0))
                self.send_header("X-Gateway-Model", engine.MODEL)
                self.send_header("X-Gateway-Workflow", engine.WORKFLOW)
                self.send_header("X-Gateway-Provider", engine.PROVIDER)
                self.send_header("X-Gateway-Revision", "7" if len(seen) == 1 else "8")
                self.end_headers()
                self.wfile.write(b'{"ok":true}')

        connection = http.client.HTTPConnection
        with HTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def local(host, port, timeout):
                self.assertEqual((host, port), ("127.0.0.1", 8790))
                return connection(*server.server_address, timeout=timeout)

            try:
                with patch.object(http.client, "HTTPConnection", side_effect=local):
                    client = engine.Engine("/unused")
                    client.version = "7"
                    body = verdict.message("什么时候？", "下午三点", False)
                    event = threading.Event()
                    self.assertTrue(client.exchange(event, body)["ok"])
                    with self.assertRaises(ValueError):
                        client.exchange(event, body)
                    with self.assertRaises(ConnectionError):
                        client.exchange(event, body)
                    self.assertEqual(len(seen), 3)
                    for path, headers, payload in seen:
                        self.assertEqual(path, "/v1/chat/completions")
                        self.assertNotIn("Authorization", headers)
                        self.assertEqual(headers["X-Gateway-Expected-Model"], engine.MODEL)
                        self.assertEqual(headers["X-Gateway-Expected-Provider"], "qwen-eval")
                        self.assertEqual(headers["X-Gateway-Expected-Revision"], "7")
                        self.assertEqual(payload, dict(body, model="eval.judge.qwen3"))
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
