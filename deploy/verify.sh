#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
mvn -B -ntp -f backend/pom.xml clean verify
# 主类必须生成 Java 21 字节码，避免构建机器升级后无意改变运行要求。
javap -verbose backend/target/classes/cn/voicelab/VoiceApplication.class | grep -q 'major version: 65$' || {
  echo '请检查编译目标，工作台主类应为 Java 21 字节码。' >&2
  exit 1
}
node tests/layout.mjs
for file in frontend/src/*.js frontend/src/*/*.js tests/*.mjs tests/*.cjs tests/support/*.cjs tests/support/*.mjs; do
  node --check "$file"
done
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/index.html'
jar tf backend/target/voice-eval.jar | grep -q 'classes/presets/sample.json'
if jar tf backend/target/voice-eval.jar | grep -Eq '(legacy/|[.]py$|[.]sqlite|[.]wav$|[.]env$)'; then
  echo '发现不应进入运行包的历史或本地文件' >&2; exit 1
fi
if [ -n "${TEST_URL:-}" ]; then
  node tests/browser.cjs
  node tests/contracts.mjs
  node tests/retry.mjs
  node tests/acceptance.mjs
  node tests/experiments.mjs
  node tests/materials.mjs
  node tests/workspace.cjs
  node tests/microphone.cjs
  node tests/decisions.mjs
  node tests/convenience.cjs
  node tests/operations.mjs
  node tests/evolution.cjs
  node tests/regression.mjs
  node tests/regression-ui.cjs
  node tests/trends.mjs
  node tests/trend-ui.cjs
fi
