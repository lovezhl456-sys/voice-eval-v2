import json
import threading
import unittest
from unittest.mock import patch
import engine
import label_draft as ld


def sample():
    return dict(op="label-draft", revision="r", passages=["看看甲的价格", "改看乙，只要周末的"])


def answer():
    d = dict.fromkeys(ld.LIMITS, "")
    d.update(intent="查价格", subject="乙", conditions="只要周末的", withdrawn="甲", key="周末价格", forbidden="选错甲")
    q = dict(intent="价格", subject="乙", conditions="只要周末的", withdrawn="甲", key="周末价格", forbidden="甲")
    raw = dict(**d, quotes=q, gap="", allowClarify=False)
    return dict(model=engine.MODEL, choices=[dict(finish_reason="stop", message={"content": json.dumps(raw)})],
                usage=dict(prompt_tokens=100, completion_tokens=20, total_tokens=120))


class LabelDraft(unittest.TestCase):
    def test_only_text(self):
        def exchange(body):
            self.assertEqual(json.loads(body["messages"][1]["content"]), sample()["passages"])
            self.assertEqual(len(body["messages"]), 2)
            self.assertFalse(body["store"] or body["stream"])
            self.assertTrue(body["response_format"]["json_schema"]["strict"])
            return answer()
        r = ld.generate(sample(), exchange, engine.MODEL)
        self.assertEqual((r["inputTokens"], r["state"]), (100, "DONE"))
        self.assertEqual(r["draft"]["quotes"]["key"], "")
        self.assertEqual(r["draft"]["quotes"]["conditions"], "只要周末的")

    def test_not_sent(self):
        for extra in [dict(title="题名"), dict(question="问题"), dict(track="音轨"), dict(answer="回答"),
                      dict(passages=[]), dict(passages=["x"]*25), dict(passages=["x"*1201]), dict(passages=["a\nb"])]:
            with self.assertRaises(ValueError):
                ld.generate({**sample(), **extra}, lambda _: self.fail(), engine.MODEL)
        with patch.object(ld.verdict, "guarded", return_value=True):
            self.assertEqual(ld.generate(sample(), lambda _: self.fail(), engine.MODEL)["state"], "GUARDED")

    def test_receipts_even_on_bad_schema(self):
        a = answer()
        a["choices"][0]["message"]["content"] = "{}"
        r = ld.generate(sample(), lambda _: a, engine.MODEL)
        self.assertEqual((r["inputTokens"], r["state"], r["draft"]), (100, "INVALID", None))
        a["usage"]["total_tokens"] += 1
        with self.assertRaises(ValueError):
            ld.generate(sample(), lambda _: a, engine.MODEL)

    def test_capacity_rejection_is_distinct_from_missing_receipt(self):
        def error(code, kind="gateway_error"):
            return json.dumps(dict(error=dict(code=code, type=kind))).encode()
        self.assertEqual(engine.rejected(429, error("workflow_capacity")), "BUSY")
        self.assertEqual(engine.rejected(402, error("voice_budget")), "BUDGET")
        for status, detail in ((429, b"no receipt"), (429, error("upstream_error")),
                               (500, error("workflow_capacity")), (429, error("capacity", "upstream"))):
            self.assertIsNone(engine.rejected(status, detail))
        with patch.object(engine.Engine, "current", return_value="bound"), patch.object(
                engine.Engine, "exchange", side_effect=engine.Declined("BUSY")) as net:
            e = engine.Engine(".")
            cancel = threading.Event()
            p = e.handle(dict(op="label-profile"), cancel)
            result = e.handle({**sample(), **p}, cancel)
            net.assert_called_once()
            self.assertEqual((result["state"], result["inputTokens"], result["draft"]), ("BUSY", 0, None))

    def test_shared_capacity(self):
        self.assertTrue(engine.SLOTS.acquire(False))
        self.assertTrue(engine.SLOTS.acquire(False))
        self.assertTrue(engine.SLOTS.acquire(False))
        try:
            self.assertFalse(engine.SLOTS.acquire(False))
        finally:
            for _ in range(3):
                engine.SLOTS.release()

    def test_revision(self):
        with patch.object(engine.Engine, "current", return_value="bound"), patch.object(engine.Engine, "exchange", return_value=answer()) as net:
            e = engine.Engine(".")
            cancel = threading.Event()
            p = e.handle(dict(op="label-profile"), cancel)
            with self.assertRaises(ValueError):
                e.handle(sample(), cancel)
            net.assert_not_called()
            self.assertEqual(e.handle({**sample(), **p}, cancel)["revision"], p["revision"])
            net.assert_called_once()
