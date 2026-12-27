# 评测报告与诊断的代码导览

本页对应 V9.12.3。页面地址维持原有的 `#report`、`#trace`、`#issues` 和 `#endpoint`。操作说明见[第一阶段](phase-one.md)和[第二阶段](phase-two.md)。

## 从界面找代码

浏览器路由由 [main.js](../frontend/src/main.js) 分派。下表中的文件名均相对于对应的目录。页面只组装数据与交互，报告、时间轴、问题追踪和判停试算可以分别打开。

| 要修改的功能 | 入口与职责 |
| --- | --- |
| 报告 | [analysis/report](../frontend/src/analysis/report/) 的 `index.js` 装载批次、保持筛选和复核来源。`overview.js` 处理任务操作和摘要，`table.js` 渲染明细，`format.js` 统一判词与时长显示。`review.js` 维护复听弹窗和意见草稿，`retest.js` 只建立复测草稿。 |
| 评测分析 | [analysis/inspection](../frontend/src/analysis/inspection/) 按需装入。`data.js`、`metrics.js`、`compare.js`、`diagnosis.js` 维护范围及计算。`load.js` 读取原报告与已核实双轨。其余模块分管总览、复听、抽样、回归和导出。与原有 `analysis/insights` 的复核摘要共存。 |
| 内容和行为判断 | [analysis/insights](../frontend/src/analysis/insights/) 的 `data.js` 合并复核依据，`outcomes.js` 计算时序和内容交叉结果，`panel.js` 显示计数与导出。原判、独立输入和时延分布见 [analysis/decision](../frontend/src/analysis/decision/)。 |
| 复听和计划 | [analysis/answers](../frontend/src/analysis/answers/) 的 `data.js` 按当前证据挑选人工意见和两路初筛，`quality.js` 判断内容，`queue.js` 处理队列。新建任务的覆盖和费用预览见 [planning](../frontend/src/planning/)。 |
| 全链路时间轴 | [analysis/trace](../frontend/src/analysis/trace/) 的 `events.js` 归一化事件、诊断并计算阶段耗时，`index.js` 绑定筛选和跟随，`view.js` 和 `inspector.js` 负责展示。`plot.js` 维护声道、波形和游标，`listening.js` 对齐同题录音与转写。`distribution.js` 供报告按需加载慢样本。 |
| 问题追踪 | [trends/issues](../frontend/src/trends/issues/) 的 `index.js` 管理路由和重载，`data.js` 解包数据、筛选可验证记录，`results.js` 管理结果分页与选择恢复，`actions.js` 处理处置和复测，`views.js` 生成界面。 |
| 判停策略 | [analysis/endpoint](../frontend/src/analysis/endpoint/) 的 `observed.js` 与 `results.js` 只处理原实播。`policies.js` 校验和试算离线分数，`frames.js` 展示分数轨迹，`simulator.js` 处理预算与选点，`chart.js` 与 `comparison.js` 展示前沿、变化和逐帧证据。 |

## 从数字追溯到原始证据

1. [ReportQuery](../backend/src/main/java/cn/voicelab/reports/ReportQuery.java) 根据用途选择查询字段与范围。[Reports](../backend/src/main/java/cn/voicelab/reports/Reports.java) 只在当前题与遍次中补齐沿用的基线。首页 `brief` 沿用 [DecisionScope](../backend/src/main/java/cn/voicelab/reports/DecisionScope.java) 的可比性判断。时间轴 `peer` 只查当前题次，判停 `endpoint` 只返回首轮时序和所需门控类型。原报告及 `answers/batch` 接口保留。
2. [AnswerOverview](../backend/src/main/java/cn/voicelab/answers/AnswerOverview.java) 按最多 24 个原通话一组，重新读取授权、标注和音轨引用。[VerifiedSignals](../backend/src/main/java/cn/voicelab/answers/VerifiedSignals.java) 至多保留 1,024 组测量。命中时仍在当前事务内核对双轨字节摘要，缺轨、字节损坏、选区或时长变化都会重新核验。缓存中没有音频、转写、人工意见或授权结论。执行预检、提交、人工保存仍走 [AnswerSources](../backend/src/main/java/cn/voicelab/answers/AnswerSources.java) 的完整核验。
3. [TraceLog](../backend/src/main/java/cn/voicelab/control/TraceLog.java) 负责事件、请求与回答代次。[ResponseTrace](../backend/src/main/java/cn/voicelab/systems/ResponseTrace.java) 处理下行归属。一个媒体帧只复用该帧的音量读数。撤回、迟到和无法归属的音频不用于推定有效首声。旧记录不补造代次。
4. [reports/issues](../backend/src/main/java/cn/voicelab/reports/issues/) 从 `IssueDesk` 进入。`IssueRepository` 只负责取数和分段，`IssueEvidence` 解释证据，`IssueClusters` 聚合症状和复发，`IssueHistory` 回放追加的处置事件，`IssuePayload` 只负责精简传输。压缩后的输入序号只在当次响应内有效。
5. [FrozenWindows](../backend/src/main/java/cn/voicelab/reports/endpoint/FrozenWindows.java) 提供冻结的判停窗口。[EndpointView](../backend/src/main/java/cn/voicelab/reports/EndpointView.java) 是配对报告的只读视图。模拟时每个阈值只查一次首次命中，按相同窗口枚举预算。手动切换模拟点不会修改实际目标或正式成绩。

## 改完如何验收

- 执行 `./deploy/verify.sh`。其中 [layout.mjs](../tests/layout.mjs) 检查模块可达、依赖方向、循环与盲审隔离，[package.mjs](../tests/package.mjs) 一次读取 JAR 目录，逐一核对 HTML、JS、CSS、SVG、固定样本和禁止打包的文件。
- 报告口径看 [report-insights.mjs](../tests/answers/report-insights.mjs)，时间轴和判停算法看 [trace.mjs](../tests/trace.mjs) 与 [endpoint.mjs](../tests/endpoint.mjs)。缓存失效看 [VerifiedSignalsTest](../backend/src/test/java/cn/voicelab/answers/VerifiedSignalsTest.java)。
- 使用[独立测试实例](../CONTRIBUTING.md)设置 `TEST_URL` 后，运行 [answer-ui.cjs](../tests/answer-ui.cjs)、[issues.mjs](../tests/issues.mjs)、[retry.mjs](../tests/retry.mjs)、[decisions.mjs](../tests/decisions.mjs)。这些脚本会写入合成任务。真实历史仅执行只读核对。
- 比较性能时固定数据、浏览器与视口，分别报告第一次读取、重复访问、响应体大小和计算耗时。录音读取、判停试算与模型实际接话时延是不同指标。
