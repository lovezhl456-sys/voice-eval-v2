#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
if [ "$(uname -s)" = Darwin ]; then
  mvn -B -ntp -f backend/pom.xml clean
  sh deploy/build-frame-timer.sh
  mvn -B -ntp -f backend/pom.xml verify
else
  mvn -B -ntp -f backend/pom.xml clean verify
fi
# 主类必须生成 Java 21 字节码，避免构建机器升级后无意改变运行要求。
javap -verbose backend/target/classes/cn/voicelab/VoiceApplication.class | grep -q 'major version: 65$' || {
  echo '请检查编译目标，工作台主类应为 Java 21 字节码。' >&2
  exit 1
}
node tests/layout.mjs
node tests/probes/boundaries.mjs
node --check deploy/media-regression.mjs
node tests/media/modules.mjs
node tests/catalog/sources.mjs
node tests/label-match.mjs
node tests/semantic/evidence.mjs
node tests/continuation.mjs
node tests/answers/performance.mjs
node tests/answers/quality.mjs
node tests/answers/review-queues.mjs
node tests/answers/report-insights.mjs
node tests/insight/metrics.mjs
node tests/insight/pairs/coverage.mjs
node tests/insight/scope/selection.mjs
node tests/insight/scope/evidence.mjs
node tests/planning/state.mjs
node tests/planning/purpose/coverage.mjs
node tests/planning/purpose/matching.mjs
node tests/planning/purpose/validation.mjs
node tests/coverage.mjs
node tests/trace.mjs
node tests/playout/evidence.mjs
node tests/playout/damaged.mjs
node tests/listening.mjs
node tests/endpoint.mjs
node tests/telephony.mjs
node tests/fulfillment.mjs
node tests/perturbation.mjs
sh -n deploy/build-frame-timer.sh
sh -n deploy/start.sh
sh -n deploy/issue-first.sh
if command -v python3 >/dev/null 2>&1; then
  (cd deploy && python3 -B -m unittest test_transfer_labels test_probe_studio)
  (cd label-worker && python3 -B -m unittest discover -s tests)
  (cd answer-worker && python3 -B -m unittest discover -s tests)
fi
for file in frontend/src/*.js frontend/src/*/*.js frontend/src/*/*/*.js frontend/src/*/*/*/*.js tests/*.mjs tests/*.cjs tests/planning/*.mjs tests/planning/*.cjs tests/planning/purpose/*.mjs tests/planning/purpose/*.cjs tests/insight/*.mjs tests/insight/scope/*.mjs tests/insight/scope/*.cjs tests/insight/pairs/*.mjs tests/insight/pairs/*.cjs tests/validation/*.mjs tests/validation/*.cjs tests/quality/*.mjs tests/quality/*.cjs tests/playout/*.mjs tests/playout/*.cjs tests/probes/*.mjs tests/probes/*.cjs tests/media/*.mjs tests/media/*.cjs tests/support/*.cjs tests/support/*.mjs; do
  node --check "$file"
done
node tests/package.mjs
sh -n deploy/integration.sh
if [ -n "${TEST_URL:-}" ]; then
  sh deploy/integration.sh
fi
