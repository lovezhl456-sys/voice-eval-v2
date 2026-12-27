#!/bin/sh
# 运行独立的 JAR 副本。打包下一版时，当前实例仍能按需加载旧版的类和前端资源。
set -eu
cd "$(dirname "$0")/.."
umask 077
java_cmd="${JAVA_HOME:+$JAVA_HOME/bin/}java"
spec=$("$java_cmd" -XshowSettings:properties -version 2>&1 | awk '$1 == "java.specification.version" {print $3}')
if ! [ "${spec%%.*}" -ge 21 ] 2>/dev/null; then
  echo '工作台需要 Java 21 或更高版本，请检查 JAVA_HOME 和 PATH。' >&2
  exit 1
fi
: "${VOICE_DB_PASSWORD:?请提供 VOICE_DB_PASSWORD}"
run_dir=${VOICE_RUN_DIR:-"$HOME/.local/share/voice-eval-v9/runtime"}
mkdir -p "$run_dir"
jar=${VOICE_JAR:-backend/target/voice-eval.jar}
if [ ! -r "$jar" ]; then
  printf '未找到 %s。请先执行 mvn -f backend/pom.xml clean verify\n' "$jar" >&2
  exit 1
fi
digest=$(shasum -a 256 "$jar" | cut -d ' ' -f 1)
target="$run_dir/voice-eval-$digest.jar"
if [ ! -f "$target" ]; then
  cp "$jar" "$target.$$.part"
  mv "$target.$$.part" "$target"
fi
test "$(shasum -a 256 "$target" | cut -d ' ' -f 1)" = "$digest"
# 可选的本机标注进程只获得模型配置和私有套接字。未配置时 Java 仍支持手工标注和基础分段。
if [ -n "${VOICE_LABEL_CONFIG:-}" ]; then
  label_dir=$(dirname "${VOICE_LABEL_SERVER:-label-worker/server.py}")
  if [ ! -x "${VOICE_LABEL_PYTHON:-}" ] || [ ! -r "$VOICE_LABEL_CONFIG" ] || [ ! -r "${VOICE_LABEL_SERVER:-label-worker/server.py}" ] ||
     [ ! -r "$label_dir/predict.py" ] || [ ! -r "$label_dir/alignment.py" ] || [ ! -r "$label_dir/recognition.py" ] || [ ! -r "$label_dir/spoken.py" ]; then
    echo '离线标注环境未就绪，保留手工标注与基础分段。' >&2
  else
    voice_sock_dir=$(mktemp -d /tmp/voice-label.XXXXXXXX)
    export VOICE_LABEL_SOCKET="$voice_sock_dir/worker.sock"
    env -i HOME="$HOME" PATH="/usr/bin:/bin" LANG="${LANG:-C}" TMPDIR="${TMPDIR:-/tmp}" \
      "$VOICE_LABEL_PYTHON" -B -s -E "${VOICE_LABEL_SERVER:-label-worker/server.py}" \
      "$VOICE_LABEL_SOCKET" "$VOICE_LABEL_CONFIG" "$$" &
  fi
fi
# GPT 回答初筛可独立关闭。仅对已确认的文字任务发送请求，与离线转写分别运行。
if [ -n "${VOICE_ANSWER_CONFIG:-}" ] && [ -n "${VOICE_LABEL_SOCKET:-}" ]; then
  judge_file=${VOICE_ANSWER_SERVER:-answer-worker/server.py}
  judge_dir=$(dirname "$judge_file")
  if [ -r "$VOICE_ANSWER_CONFIG" ] && [ -r "$judge_file" ] && [ -r "$judge_dir/engine.py" ] && [ -r "$judge_dir/verdict.py" ] && [ -r "$judge_dir/semantic.py" ] && [ -r "$judge_dir/label_draft.py" ]; then
    judge_sock_dir=$(mktemp -d /tmp/voice-answer.XXXXXXXX)
    export VOICE_ANSWER_SOCKET="$judge_sock_dir/answers.sock"
    env -i HOME="$HOME" PATH="/usr/bin:/bin" LANG="${LANG:-C}" TMPDIR="${TMPDIR:-/tmp}" \
      "$VOICE_LABEL_PYTHON" -B -s -E "$judge_file" "$VOICE_ANSWER_SOCKET" "$VOICE_ANSWER_CONFIG" "$$" &
  else
    echo '本机回答判断配置不完整，保留实播转写与人工复听。' >&2
  fi
fi
exec "$java_cmd" -Xmx768m -jar "$target" "$@"
