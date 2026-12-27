"""在两个本机 V9 库之间增量迁移已冻结的单轨标注题。默认只预览，不复制任务和回答。"""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import io
import wave
import subprocess


# 只选这条数据链上的列，不复制生成列、全局策略、作业、授权或其他题的音频。
SCHEMA = {
    "vl_audio": (1, "id wav duration_ms created"),
    "vl_annotation": (2, "id version kind title payload created"),
    "vl_label_task": (1, "id annotation_id base_version request_id engine state total done output_version metadata notice created updated"),
    "vl_label_chunk": (2, "task_id position_no payload"),
    "vl_sample": (1, "id title mode fingerprint spec source original_no created"),
    "vl_holdout": (1, "family split_name used_job updated"),
    "vl_family_member": (1, "sample_id family"),
    "vl_label_case": (4, "annotation_id version position_no sample_id start_ms end_ms created"),
}
DIGEST = re.compile(r"[0-9a-f]{64}")
IDENTIFIER = re.compile(r"[a-zA-Z0-9._-]{1,100}")


def check(ok, message):
    if not ok:
        raise ValueError(message)


def manifest(items):
    check(isinstance(items, list) and 1 <= len(items) <= 200, "冻结清单须有 1–200 项")
    for row in items:
        check(isinstance(row, dict), "清单项须为对象")
        for field in ("id", "annotation", "fingerprint", "sha", "source"):
            pattern = IDENTIFIER if field in ("id", "annotation") else DIGEST
            check(isinstance(row.get(field), str) and pattern.fullmatch(row[field]), "清单字段不完整")
    for field in ("id", "fingerprint"):
        check(len({x[field] for x in items}) == len(items), "不能重复导入同一用例")
    return items


def literal(value, binary=False):
    if value is None:
        return "NULL"
    data = value if isinstance(value, bytes) else value.encode()
    x = "X'" + data.hex() + "'"
    return x if binary else "CONVERT(" + x + " USING utf8mb4)"


def matches(field, values):
    values = sorted(set(values))
    return field + " IN (" + ",".join(literal(s, True) for s in values) + ")" if values else "FALSE"


class Client:
    def __init__(self, mysql, conf, name):
        check(re.fullmatch("[a-zA-Z0-9_]+", name), "无效的库名")
        check(conf.is_file() and not conf.is_symlink() and conf.stat().st_uid == os.getuid()
              and not conf.stat().st_mode & 0o077, "连接配置须为当前用户的私有文件")
        self.name = name
        self.cmd = [mysql, "--defaults-file=" + str(conf), "--protocol=socket", "--skip-reconnect", "--batch", "--raw",
                    "--quick", "--unbuffered", "--skip-column-names", "--default-character-set=utf8mb4",
                    "--max-allowed-packet=128M", name]

    @contextmanager
    def connect(self):
        with subprocess.Popen(self.cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
            self.process = process
            try:
                self.sql("SET time_zone='+00:00'")
                [info] = self.sql("SELECT @@server_uuid,DATABASE()")
                check(info[1] == self.name, "库名不一致")
                self.server = tuple(info)
                names = matches("table_name", SCHEMA)
                tables = self.sql("SELECT table_name FROM information_schema.tables WHERE table_schema=DATABASE() "
                                  "AND engine='InnoDB' AND " + names)
                check({t[0] for t in tables} == set(SCHEMA), "需要包含全部事务表的 V9 数据库")
                yield self
            finally:
                process.stdin.close()
                process.wait(timeout=15)

    def sql(self, query):
        p = self.process
        end = secrets.token_hex(20)
        p.stdin.write((query + ";SELECT '" + end + "';\n").encode())
        p.stdin.flush()
        result = []
        while True:
            data = p.stdout.readline()
            if not data:
                # 原始 SQL 错误可能含有录音、转写或主键，不能直接输出。
                code = re.search(rb"ERROR ([0-9]+)", p.stderr.read(600))
                raise RuntimeError("本机数据库拒绝本步，错误号 " + (code[1].decode() if code else "未知"))
            if data.strip() == end.encode():
                return result
            result.append(data.rstrip(b"\n").decode().split("\t"))

    def read(self, table, where, lock=False):
        count, cols = SCHEMA[table]
        fields = cols.split()
        select = ",".join("IFNULL(HEX(CAST(`" + k + "` AS BINARY)),'-')" for k in fields)
        data = self.sql("SELECT " + select + " FROM " + table + " WHERE " + where + (" FOR UPDATE" if lock else ""))
        rows = {}
        for values in data:
            check(len(values) == len(fields), "导入字段不完整")
            row = tuple(None if s == "-" else bytes.fromhex(s) if name == "wav" else bytes.fromhex(s).decode()
                        for name, s in zip(fields, values))
            rows[row[:count]] = row
        check(len(rows) == len(data), "来源主键重复")
        return rows

    def add(self, table, rows):
        columns = SCHEMA[table][1].split()
        names = ",".join("`" + k + "`" for k in columns)
        # 音频逐条提交给同一事务。文本集中写入，不将内容拼接到命令参数。
        batch = 1 if table == "vl_audio" else 32
        for i in range(0, len(rows), batch):
            data = ",".join("(" + ",".join(literal(v, col == "wav") for col, v in zip(columns, row)) + ")"
                            for row in rows[i:i+batch])
            self.sql("INSERT INTO " + table + "(" + names + ") VALUES " + data)


def pcm(data):
    with wave.open(io.BytesIO(data)) as w:
        check((w.getnchannels(), w.getsampwidth(), w.getframerate()) == (1, 2, 16000), "需要单声道 16 kHz PCM16")
        frames = w.readframes(w.getnframes())
        check(len(frames) == 2*w.getnframes(), "录音不完整")
        return frames


def verify_case(value, link, raw, clip):
    # 顺序须与 Sample.Spec 和 Library.save 一致，JSON 列读回可能已经重排键。
    keys = "clips expected instruction afterMs durationMs wire rule".split()
    spec = json.loads(value[4])
    check(value[2] == "SINGLE" and value[5] == "USER" and set(spec) == set(keys), "仅支持标注生成的单轨题")
    ordered = {k: spec[k] for k in keys}
    encoded = json.dumps([value[5], value[2], ordered], ensure_ascii=False, separators=(",", ":")).encode()
    check(hashlib.sha256(encoded).hexdigest() == value[3], "用例正文与登记的指纹不一致")
    start, end = int(link[4]), int(link[5])
    original = pcm(raw)
    check(0 <= start < end <= len(original)//32 and spec["durationMs"] == end-start and
          spec["wire"] == "pcm" and spec["afterMs"] == 0 and original[start*32:end*32] == pcm(clip),
          "选区与实际回放不一致")


def source(db, items):
    ids = [r["id"] for r in items]
    labels = [r["annotation"] for r in items]
    sounds = {r[key] for r in items for key in ("sha", "source")}
    where = {
        "vl_annotation": matches("id", labels),
        "vl_sample": matches("id", ids),
        "vl_label_task": matches("annotation_id", labels),
        "vl_family_member": matches("sample_id", ids),
        "vl_label_case": matches("sample_id", ids),
        "vl_audio": matches("id", sounds),
    }
    data = {t: db.read(t, w) for t, w in where.items()}
    where["vl_label_chunk"] = matches("task_id", [k[0] for k in data["vl_label_task"]])
    where["vl_holdout"] = matches("family", [r[1] for r in data["vl_family_member"].values()])
    for t in ("vl_label_chunk", "vl_holdout"):
        data[t] = db.read(t, where[t])
    check(len(data["vl_audio"]) == len(sounds), "来源音频缺失")
    for key, wav, duration, _ in data["vl_audio"].values():
        check(wav[:4] == b"RIFF" and wav[8:12] == b"WAVE" and hashlib.sha256(wav).hexdigest() == key,
              "音频格式或摘要不一致")
    check({k[0] for k in data["vl_sample"]} == set(ids), "来源用例不完整")
    check({k[0] for k in data["vl_annotation"]} == set(labels), "来源标注不完整")
    check(len(data["vl_label_case"]) == len(items), "单轨用例应各有一项标注来源")
    for row in items:
        sample, label = row["id"], row["annotation"]
        value = data["vl_sample"][(sample,)]
        spec = json.loads(value[4])
        check(value[3] == row["fingerprint"] and spec["clips"] == [row["sha"]], "用例或片段指纹不一致")
        check((sample,) in data["vl_family_member"], "缺少同源关系")
        family = data["vl_family_member"][(sample,)][1]
        check((family,) in data["vl_holdout"], "缺少同源分组")
        group = data["vl_holdout"][(family,)]
        check(group[1] != "HOLDOUT" or group[2], "未首测的留出题请走独立授权流程")
        links = [r for r in data["vl_label_case"].values() if r[3] == sample]
        check(len(links) == 1 and links[0][0] == label, "用例与选区不对应")
        link = links[0]
        check((label, link[1]) in data["vl_annotation"] and int(link[5]) > int(link[4]), "找不到标注版本或片段")
        verify_case(value, link, data["vl_audio"][(row["source"],)][1], data["vl_audio"][(row["sha"],)][1])
        for key, ann in data["vl_annotation"].items():
            if key[0] != label:
                continue
            p = json.loads(ann[4])
            check(p["track"] == row["source"] and not p.get("other") and p["allowed"] is False
                  and p["split"] in ("dev", "evaluation", "holdout"), "源轨、用途或授权不符")
            if key == (label, link[1]):
                check(0 <= int(link[2]) < len(p["items"]) and
                      {"dev": "DEVELOP", "evaluation": "REGRESSION", "holdout": "HOLDOUT"}[p["split"]] == group[1],
                      "选区位置或同源分组用途不符")
    for record in data["vl_label_task"].values():
        task, label, version = record[:3]
        check(record[5] == "COMPLETED" and record[6] == record[7]
              and sum(k[0] == task for k in data["vl_label_chunk"]) == int(record[6])
              and (label, version) in data["vl_annotation"] and (label, record[8]) in data["vl_annotation"],
              "预标任务未完成或无法回查")
    where["vl_sample"] += " OR " + matches("fingerprint", [r["fingerprint"] for r in items])
    return data, where


def same_audio(a, b):
    # 两个历史导入器对同一份 WAV 有截尾和四舍五入的差异。音频内容必须逐字节相同。
    if a[:2] != b[:2]:
        return False
    if a[2] == b[2]:
        return True
    with wave.open(io.BytesIO(a[1])) as w:
        frames, hz = w.getnframes(), w.getframerate()
    return {int(a[2]), int(b[2])} == {frames*1000//hz, (frames*1000+hz//2)//hz}


def delta(table, src, dest):
    # 已有记录不改写。音频的入库时间可以不同，兼容按采样数验证过的时长取整。
    for key, row in dest.items():
        a = src.get(key)
        # 固定任务启动会刷新同源组的 updated。核对用途和首次使用的原始编号，保留日常库的更新时间。
        if table == "vl_holdout" and a is not None and a[:3] == row[:3]:
            continue
        check(a is not None and (a == row or (table == "vl_audio" and same_audio(a, row))),
              table + " 存在其他版本或同指纹不同登记，停止写入")
    return [src[k] for k in sorted(src.keys()-dest.keys())]


def check_groups(dest, data, items, lock):
    # 与 LabelCases.family 一样，不能将同一原声登记到另一用途或绕开已有同源组。
    sounds = {r[key] for r in items for key in ("sha", "source")}
    suffix = " FOR UPDATE" if lock else ""
    conflict = dest.sql("SELECT 1 FROM vl_annotation WHERE payload->>'$.split'='train' AND (" +
                        matches("payload->>'$.track'", sounds) + " OR " +
                        matches("payload->>'$.other'", sounds) + ") LIMIT 1" + suffix)
    check(not conflict, "目标库同轨或片段已有训练标注")
    for row in items:
        origin = row["source"]
        name = data["vl_family_member"][(row["id"],)][1]
        payload = next(json.loads(v[4]) for k, v in data["vl_annotation"].items() if k[0] == row["annotation"])
        sql = ("SELECT m.family FROM vl_sample s JOIN vl_family_member m ON m.sample_id=s.id WHERE "
               "s.id=" + literal(payload.get("source") or "", True) +
               " OR JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(" + literal(origin) + "))"
               " OR JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(" + literal(row["sha"]) + "))"
               " OR EXISTS(SELECT 1 FROM vl_label_case c JOIN vl_annotation a ON c.annotation_id=a.id AND "
               "c.version=a.version WHERE c.sample_id=s.id AND a.payload->>'$.track'=" + literal(origin, True) + ")")
        check(all(group == name for group, in dest.sql(sql + suffix)), "目标库已有不同同源组")


def sync(src, dest, items, apply=None):
    check(src.server != dest.server, "不能在同一库内迁移")
    manifest(items)
    check(apply is None or isinstance(apply, str) and DIGEST.fullmatch(apply), "写入必须提供完整预览摘要")
    src.sql("START TRANSACTION READ ONLY")
    data, where = source(src, items)
    src.sql("COMMIT")
    dest.sql("START TRANSACTION" if apply else "START TRANSACTION READ ONLY")
    check_groups(dest, data, items, bool(apply))
    # 所有写入完成并逐项核验后才提交，出错断开连接即整体回滚。
    chunks = {}
    digest = hashlib.sha256(json.dumps([src.server, dest.server, items], sort_keys=True).encode())
    for k in SCHEMA:
        old = dest.read(k, where[k], bool(apply))
        chunks[k] = delta(k, data[k], old)
        for key, row in sorted(data[k].items()):
            digest.update(json.dumps([k, key in old, [hashlib.sha256(v).hexdigest() if isinstance(v, bytes) else v
                                                    for v in row]], ensure_ascii=False).encode())
    report = {"plan": digest.hexdigest(), "source": {k: len(v) for k, v in data.items()},
              "insert": {k: len(v) for k, v in chunks.items()}}
    if apply:
        check(apply == report["plan"], "来源、清单或已有内容变化，请重做预览")
        for table, rows in chunks.items():
            dest.add(table, rows)
        for k in SCHEMA:
            check(not delta(k, data[k], dest.read(k, where[k], True)), "事务内读回缺失")
        check_groups(dest, data, items, True)
        report["applied"] = True
    dest.sql("COMMIT")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--mysql", default="mysql")
    for side in ("source", "target"):
        parser.add_argument("--"+side+"-config", type=Path, required=True)
        parser.add_argument("--"+side+"-db", required=True)
    parser.add_argument("--apply", help="填写上次预览的 plan 摘要，缺省不写入")
    args = parser.parse_args()
    os.umask(0o077)
    records = json.loads(args.manifest.read_bytes())
    a = Client(args.mysql, args.source_config, args.source_db)
    b = Client(args.mysql, args.target_config, args.target_db)
    with a.connect() as src, b.connect() as dest:
        print(json.dumps(sync(src, dest, records, args.apply), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
