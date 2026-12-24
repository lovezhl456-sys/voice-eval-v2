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
exec "$java_cmd" -Xmx768m -jar "$target" "$@"
