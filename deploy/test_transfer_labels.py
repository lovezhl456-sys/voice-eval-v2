"""仅用构造的 WAV 与事务替身，不能连接工作台数据库。"""
import copy
import hashlib
import io
import json
import unittest
import wave

import transfer_labels as transfer


def sound(pcm):
    data = io.BytesIO()
    with wave.open(data, "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", ""))
        w.writeframes(pcm)
    wav = data.getvalue()
    return hashlib.sha256(wav).hexdigest(), wav


def example():
    original = b"\0\0"*16 + b"\x01\x02"*32 + b"\0\0"*12
    track, raw = sound(original)
    key, clip = sound(original[32:96])
    spec = dict(clips=[key], expected="", instruction="", afterMs=0, durationMs=2, wire="pcm",
                rule='{"labelEvent":{"action":"REPLY"}}')
    body = json.dumps(["USER","SINGLE",spec], ensure_ascii=False, separators=(",", ":"))
    fp = hashlib.sha256(body.encode()).hexdigest()
    manifest = [dict(id="s", annotation="a", source=track, sha=key, fingerprint=fp)]
    annotation = json.dumps(dict(track=track, split="holdout", allowed=False, items=[{}]))
    rows = {
        "vl_annotation": [("a", str(v), typ, "题", annotation, "t") for v,typ in [(1,"machine"), (2,"manual")]],
        "vl_sample": [("s", "题", "SINGLE", fp, json.dumps(spec, sort_keys=True), "USER", None, "t")],
        "vl_label_case": [("a","2","0","s","1","3","t")],
        "vl_audio": [(track, raw, "3", "t"),(key, clip, "2", "t")],
        "vl_holdout": [("f","HOLDOUT","seen","t")],
        "vl_family_member": [("s","f")],
        "vl_label_task": [("x","a","1","q","ASR","COMPLETED","1","1","2","{}","","t","t")],
        "vl_label_chunk": [("x","0","{}")],
    }
    return manifest, Database(("source", "qa"), rows)


class Database:
    def __init__(self, server=("target", "daily"), data=None):
        self.server, self.calls, self.rows = server, [], {}
        self.training = False
        self.other_group = False
        self.skip = None
        for k, (size, _) in transfer.SCHEMA.items():
            self.rows[k] = {row[:size]: row for row in (data or {}).get(k, [])}

    def read(self, k, where, lock=False):
        return dict(self.rows[k])

    def sql(self, statement):
        self.calls.append(statement)
        if statement.startswith("SELECT 1") and self.training:
            return [["1"]]
        if statement.startswith("SELECT m.family") and self.other_group:
            return [["another"]]
        return []

    def add(self, key, rows):
        if key != self.skip:
            for row in rows:
                primary = row[:transfer.SCHEMA[key][0]]
                if primary in self.rows[key]:
                    raise RuntimeError("重复写入")
                self.rows[key][primary] = row


class FrozenTransfer(unittest.TestCase):
    def setUp(self):
        self.items, self.src = example()
        self.dest = Database()

    def transfer(self, digest=None):
        return transfer.sync(self.src, self.dest, self.items, digest)

    def test_preview_insert_repeat(self):
        plan = self.transfer()
        self.assertFalse(any(self.dest.rows.values()))
        self.assertIn("START TRANSACTION READ ONLY", self.dest.calls)
        self.assertEqual(plan["insert"]["vl_annotation"], 2)
        self.assertTrue(self.transfer(plan["plan"])["applied"])
        self.assertEqual(self.src.rows, self.dest.rows)
        self.dest.rows["vl_holdout"][("f",)] = ("f","HOLDOUT","seen","later")
        self.assertEqual(sum(self.transfer()["insert"].values()), 0)
        self.dest.rows["vl_holdout"][("f",)] = ("f","HOLDOUT","different","later")
        with self.assertRaisesRegex(ValueError, "其他版本"):
            self.transfer()

    def test_changed_plan_and_existing_review(self):
        plan = self.transfer()["plan"]
        previous = self.src.rows["vl_annotation"][("a","2")]
        self.src.rows["vl_annotation"][("a","2")] = (*previous[:-1], "t2")
        with self.assertRaisesRegex(ValueError, "重做预览"):
            self.transfer(plan)
        self.assertFalse(any(self.dest.rows.values()))
        self.dest.rows["vl_annotation"][("a","2")] = previous
        with self.assertRaisesRegex(ValueError, "其他版本"):
            self.transfer()
        self.assertEqual(self.dest.rows["vl_annotation"][("a","2")], previous)

    def test_failed_readback_never_commits(self):
        self.dest.skip = "vl_label_case"
        with self.assertRaisesRegex(ValueError, "读回缺失"):
            self.transfer(self.transfer()["plan"])
        self.assertNotEqual(self.dest.calls[-1], "COMMIT")

    def test_rounding_requires_equal_bytes(self):
        record = self.src.rows["vl_audio"][(self.items[0]["source"],)]
        self.assertTrue(transfer.same_audio(record, (*record[:2], "4", "earlier")))
        self.assertFalse(transfer.same_audio(record, (*record[:2], "5", "earlier")))
        self.assertFalse(transfer.same_audio(record, (record[0], record[1]+b"_", "3", "t")))

    def test_corrupt_spec_link_or_prelabel(self):
        safe = copy.deepcopy(self.src.rows)
        for table, key, index, value in [
                ("vl_sample", ("s",), 4, safe["vl_sample"][("s",)][4].replace("pcm", "pcmu")),
                ("vl_label_case", ("a","2","0","s"), 4, "0"),
                ("vl_holdout", ("f",), 2, None), ("vl_label_task", ("x",), 5, "RUNNING"),
                ("vl_annotation", ("a","2"), 4, safe["vl_annotation"][("a","2")][4].replace("false","true"))]:
            with self.subTest(table=table):
                self.src.rows = copy.deepcopy(safe)
                row = list(self.src.rows[table][key])
                row[index] = value
                self.src.rows[table][key] = tuple(row)
                with self.assertRaises(ValueError):
                    self.transfer()
                self.assertFalse(any(self.dest.rows.values()))

    def test_same_database_conflicts_and_bad_inputs(self):
        self.dest.training = True
        with self.assertRaisesRegex(ValueError, "训练"):
            self.transfer()
        self.dest.training, self.dest.other_group = False, True
        with self.assertRaisesRegex(ValueError, "同源组"):
            self.transfer()
        self.dest.server = self.src.server
        with self.assertRaisesRegex(ValueError, "同一库"):
            self.transfer()
        for invalid in ([], ["a"], self.items*2, [dict(self.items[0], source="bad")]):
            with self.assertRaises(ValueError):
                transfer.manifest(invalid)


if __name__ == "__main__":
    unittest.main()
