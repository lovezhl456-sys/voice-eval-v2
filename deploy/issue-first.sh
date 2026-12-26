#!/bin/sh
# 仅供已应用 V15 问题历史的独立预览库使用，保留原 SQL 和校验和。
set -eu
case "$1" in
  /*) dest=$1 ;;
  *) echo "请指定一个尚不存在的绝对目录。" >&2; exit 2 ;;
esac
cd "$(dirname "$0")/../backend/src/main/resources/db/migration"
test -f V15__speaker_history.sql && test -f V16__issue_history.sql || exit 1
mkdir -m 700 "$dest"
for file in *.sql; do
  case "$file" in
    V15__speaker_history.sql) name=V16__speaker_history.sql ;;
    V16__issue_history.sql) name=V15__issue_history.sql ;;
    *) name=$file ;;
  esac
  cp "$file" "$dest/$name"
done
