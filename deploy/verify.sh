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
node tests/label-match.mjs
node tests/continuation.mjs
node tests/answers/performance.mjs
node tests/answers/quality.mjs
sh -n deploy/start.sh
if command -v python3 >/dev/null 2>&1; then
  (cd label-worker && python3 -B -m unittest discover -s tests)
  (cd answer-worker && python3 -B -m unittest discover -s tests)
fi
for file in frontend/src/*.js frontend/src/*/*.js frontend/src/*/*/*.js tests/*.mjs tests/*.cjs tests/quality/*.mjs tests/quality/*.cjs tests/support/*.cjs tests/support/*.mjs; do
  node --check "$file"
done
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/index.html'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/label-review.html'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/quality/desk.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/quality.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/presets/sample.json'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/editor.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/labeling.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/batch-cases.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/analysis/timing.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/analysis/continuation.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/timing.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/answers.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/analysis/answers/desk.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/analysis/answers/listen.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/analysis/answers/experiment.js'
for entry in analysis/answers/checklist analysis/answers/quality analysis/answers/performance analysis/answers/position labeling/answer-return shared/holdout; do
  jar tf backend/target/voice-eval.jar | grep -q "classes/static/src/$entry.js"
done
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/regression/recheck.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/label-editor.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/guide.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/turn-zoom.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/guide.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/shared/selection.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/transcript/review.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/analysis/recognition.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/originals.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/queue/progress.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/queue/selection.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/transcript/reference.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/shared/text-diff.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/transcript.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/transcript/effect.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/effect.css'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/src/labeling/originals.js'
jar tf backend/target/voice-eval.jar | grep -q 'classes/static/styles/originals.css'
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
  node tests/labels.mjs
  node tests/label-batch.mjs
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
  node tests/regression/holdout-start.mjs
  node tests/quality/desktop.cjs
  node tests/quality/bridge.cjs
  node tests/workspace.cjs
  node tests/microphone.cjs
  node tests/decisions.mjs
  node tests/convenience.cjs
  node tests/operations.mjs
  node tests/model-wait.mjs
  node tests/evolution.cjs
  node tests/regression.mjs
  node tests/regression-ui.cjs
  node tests/trends.mjs
  node tests/trend-ui.cjs
fi
