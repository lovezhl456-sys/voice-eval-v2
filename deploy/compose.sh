#!/bin/sh
# 首次运行时生成仅当前用户可读的实例配置。重复执行不会重置数据库密码。
set -eu
cd "$(dirname "$0")/.."
umask 077
if [ ! -e .env ]; then
  command -v openssl >/dev/null || { echo "缺少 openssl，请按照 README 准备 .env"; exit 1; }
  db=$(openssl rand -hex 26)
  operator=$(openssl rand -hex 26)
  (set -C; printf 'VOICE_DB_PASSWORD=%s\nVOICE_ADMIN_TOKEN=%s\nVOICE_PORT=8769\n' "$db" "$operator" > .env)
fi
if [ "$#" -eq 0 ]; then
  docker compose up -d --build
  printf '浏览器打开 http://127.0.0.1:%s/voice-eval/\n' "$(sed -n 's/^VOICE_PORT=//p' .env)"
  echo '外发评测和接入新系统时，在管理授权中输入 .env 中的 VOICE_ADMIN_TOKEN。不要分享此文件。'
else
  exec docker compose "$@"
fi
