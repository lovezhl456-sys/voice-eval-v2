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
node tests/catalog/sources.mjs
node tests/label-match.mjs
node tests/semantic/evidence.mjs
node tests/continuation.mjs
node tests/answers/performance.mjs
node tests/answers/quality.mjs
node tests/answers/review-queues.mjs
node tests/answers/report-insights.mjs
node tests/insight/metrics.mjs
node tests/coverage.mjs
node tests/trace.mjs
node tests/listening.mjs
node tests/endpoint.mjs
node tests/telephony.mjs
node tests/fulfillment.mjs
node tests/perturbation.mjs
sh -n deploy/start.sh
sh -n deploy/issue-first.sh
if command -v python3 >/dev/null 2>&1; then
  (cd deploy && python3 -B -m unittest test_transfer_labels)
  (cd label-worker && python3 -B -m unittest discover -s tests)
  (cd answer-worker && python3 -B -m unittest discover -s tests)
fi
for file in frontend/src/*.js frontend/src/*/*.js frontend/src/*/*/*.js tests/*.mjs tests/*.cjs tests/insight/*.mjs tests/validation/*.mjs tests/validation/*.cjs tests/quality/*.mjs tests/quality/*.cjs tests/support/*.cjs tests/support/*.mjs; do
  node --check "$file"
done
node tests/package.mjs
if [ -n "${TEST_URL:-}" ]; then
  node tests/browser.cjs
  node tests/contracts.mjs
  node tests/retry.mjs
  node tests/acceptance.mjs
  node tests/experiments.mjs
  node tests/materials.mjs
  node tests/labels.mjs
  node tests/label-batch.mjs
  node tests/semantic/cases.mjs
  node tests/semantic/browser.cjs
  node tests/label-concurrency.mjs
  node tests/label-queue.mjs
  node tests/label-ui.cjs
  node tests/label-flow.cjs
  node tests/label-guide.cjs
  node tests/label-text.cjs
  node tests/label-reference.cjs
  node tests/label-originals.cjs
  node tests/label-volume.cjs
  node tests/label-effect.cjs
  node tests/recognition.cjs
  node tests/label-compare.cjs
  node tests/quality/rounds.mjs
  node tests/quality/exclusions.mjs
  node tests/quality/policies.mjs
  node tests/quality/replay.mjs
  node tests/timing-ui.cjs
  node tests/answer-ui.cjs
  node tests/answers/return.cjs
  node tests/insight/flows.mjs
  node tests/regression/holdout-start.mjs
  node tests/quality/desktop.cjs
  node tests/quality/bridge.cjs
  node tests/workspace.cjs
  node tests/catalog/directory.cjs
  node tests/microphone.cjs
  node tests/decisions.mjs
  node tests/issues.mjs
  node tests/validation/contracts.mjs
  node tests/validation/browser.cjs
  node tests/convenience.cjs
  node tests/operations.mjs
  node tests/model-wait.mjs
  node tests/evolution.cjs
  node tests/regression.mjs
  node tests/regression-ui.cjs
  node tests/trends.mjs
  node tests/trend-ui.cjs
fi
