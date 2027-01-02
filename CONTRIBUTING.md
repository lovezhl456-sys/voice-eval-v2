# 开发与验证

- 后端使用 JDK 21、Maven 3.9、独立 MySQL 8.4 库。前端为静态 ES 模块，使用 Node.js 24 做语法和协议检查。运行时不需要 Node。
- `./deploy/verify.sh` 构建、执行单元测试、检查静态资源和发布包。浏览器脚本使用已有 Playwright 与无头 Chromium。
- 集成验收请使用新的本机数据库、隔离端口及空实例，测试会创建合成材料和任务。不要对日常数据库运行测试。先启动 JAR，设置指向本机实例的 `TEST_URL`，例如 `http://127.0.0.1:18769/voice-eval/`。
- 运行 `node tests/browser.cjs` 验证示例、关页、复听、恢复与跨批配对。运行 `node tests/contracts.mjs` 验证外发授权、幂等性、音频、提交、取消及多种协议。独立来电验证见[电话说明](docs/telephony.md)。CI 的运行环境见 完整仓库中的 `.github/workflows/ci.yml`。
- 改动模型、时钟或音频逻辑时另做相关档位验证。保留失败证据和版本边界，不为跑测试调用未批准的真实付费线路。
- 不提交部署密钥、评测音频、导出材料、构建目录或日志。发布配置只能引用环境变量，示例使用合成输入。新功能按职责放在对应模块，避免扩大控制器职责。

## V9.1 专项

在隔离实例设置 TEST_URL 后，按顺序运行原浏览器与契约测试、tests/retry.mjs、tests/acceptance.mjs、tests/experiments.mjs、tests/materials.mjs、tests/workspace.cjs、tests/catalog/directory.cjs、tests/microphone.cjs。统一入口 ./deploy/verify.sh 已包含这些检查，实例需要预先启动。麦克风测试只使用页面内测试输入，先插入一项占用媒体资源的任务，验证排队时未开启采集。tests/presets.mjs 仅在已经导入原始固定题的隔离实例手动执行，按 16 题档使用本机回声检查投递与留存。没有接入真实目标时不能据此给出语音模型质量结论。

## V9.2 验收回归

- 隔离实例上运行 node tests/decisions.mjs。取一段示例录音创建 20 道不同预期的题，检查两版本共 40 通的独立输入、回答证据、听评规则、过期快照和历史读回。
- node tests/convenience.cjs 覆盖跨页配对、两题三版、提交响应丢失、快照门槛与题组、对练任务、标注和听评草稿。配对翻页使用受控页面夹具，若安装了题库，另抽查真实准备请求和选题快照。
- 两项已经加入验证入口及 CI。补查有归档实例的历史通话首、中、末行和键盘返回，有管理授权实例的普通与授权任务列表。图形检查使用无头浏览器，真实模型和外部电话另行授权。

## V9.3 任务和复测保护

- 使用独立空库启动待测 JAR，`TEST_URL` 必须指向回环隔离端口，保留 `NODE_PATH` 和可用的无头 Chromium。`./deploy/verify.sh` 和 CI 已串联以下检查。启动包副本与源码应一致。
- `node tests/operations.mjs` 使用本机可控的 WAV 应答端，等首通发出再暂停。验证排队及在途状态、授权与过期修订、费用余量、停止、只选第 2 遍、来源版本、局部条件与快照。示例修复 4 项应有 20 项未覆盖。
- `node tests/evolution.cjs` 通过界面校验清单异常、暂停导入、替换坏文件、去重、基线顺序、方案归档和恢复、按通暂停及继续、复听返回位置与筛选、脱敏下载、局部和完整范围。
- 有公开材料的隔离实例另测跨页选择和原题号。涉及暂停持久化时，将一批本机回声停在通话之间，重启后确认状态、已完成编号和剩余通数，恢复后检查每通只执行一次。开启管理令牌时检查普通访问不能保存方案或确认外发续测。正式站只做只读复核。

## 回归计划与版本趋势

- 在空白隔离库运行 `node tests/regression.mjs`、`node tests/regression-ui.cjs`、`node tests/trends.mjs` 和 `node tests/trend-ui.cjs`。统一脚本及 CI 已包含这四组。验证首版采集、复用与重采、双击去重、断网找回、指定版本、停止和重算，再查看受控回答在七条记录中的首次退步、持续、修复和复发。浏览器测试覆盖键盘返回、顺序、乱序请求、脱敏下载、同题对比及精确复测。
- 定时专项单独运行。仅在回环隔离实例为服务端和测试端同时设置 `VOICE_REGRESSION_GRANTS=true`，然后执行 `node tests/regression-schedule.mjs`。自动等待下一可用分钟，回环 WAV 首通挂起后撤销授权。确认只收到第一通，再检查待确认、已过期、暂停、预算与重复确认。不要在含真实目标、录音或定时执行计划的实例开启测试。
- 升级演练需保持原 MySQL 排序规则，见[部署](docs/deployment.md)。核实历史录音只读、计划开关和趋势开关相互独立。重要变更按 [AGENTS.md](AGENTS.md) 选用固定样本。分别对照手动报告、自动修订和趋势窗口的共同分母。

## V9.6 语料标注和时序用例

- `deploy/verify.sh` 和 CI 包含 `tests/labels.mjs`、`tests/label-ui.cjs`。在全新隔离服务上检查分轨、无声、重复请求、重跑、旧版、用途限制、草稿冲突、回查、筛选和真实回声的区间抢答。共用的录音夹具在 `tests/support/label-fixture.mjs`，不使用个人录音。
- 如有 Python 3，验证入口还执行 `cd label-worker && python3 -B -m unittest discover -s tests`。缺少 NumPy 时跳过 CTC 路径用例，实际推理须另备本机环境。验证可选引擎时用获准的样本分别测试空记录、人先保存、暂停、跨进程重启续跑和对齐缺口。核对既有建议未重写、完整版本仍需人审。检查未配置时可手工或基础分段。
- 改动时钟或投递时，按项目规定的档位检查固定样本。标注题单独检查确认区间内、外及旧回答未在播时的判定，不把回声结果当作模型能力。

## V9.8 质检专项

- `tests/quality/rounds.mjs` 覆盖两席隔离、初判后再听后文、拒绝越权的阶段跳转、分歧裁决、复判不增加人工票、时间映射与完整空白。`exclusions.mjs` 覆盖跨用途同源、已经回放的原件、训练导出、样本不足和旧版本证据失效。
- `policies.mjs` 使用隔离夹具模拟独立留出，检查同源合并、启用前后、抽检扣留、后续自动处理、分歧撤回和不得重用旧证据。此处不同代号的模拟意见只验证程序逻辑。
- `replay.mjs` 用同一原声做三种时序判断，对照两版回声，检查旧报告与独立输入。`bridge.cjs` 用两个回环级联端触发真实的版本退步，核对原记录、定位位置、转写题和字符错误率。`desktop.cjs` 使用两个隔离浏览器上下文，核对网页请求范围、重载恢复、第三人裁决、回填与试算。
- 以上均已接入验证脚本与 CI。使用独立空库，不能针对日常库填入测试票。另有离线模型时，用获准录音验证截取摘要与实际调用范围，确认模型输出没有改变人工状态。修改通话时钟或评分另跑固定 16 题。

## V9.9 标注与回放检查

- 模型可选。`label-worker` 内运行 `python3 -B -m unittest discover -s tests`。在不含权重的环境可验证边界计算、对齐缺口与复用条件。实际性能请在同机、同一批原声、相同模型和同一顺序下测从入队到最后一份完成的时间，保留未检出和失败条数。
- `tests/label-queue.mjs` 测在途任务、分批查询、并发修订和恢复。`label-guide.cjs` 测时序复核、位置微调和回归草稿。`label-text.cjs` 在浏览器只为合成片段提供对照文字，实际保存、版本、用途和转题由后端处理。`label-batch.mjs`、`label-flow.cjs` 覆盖签名、选区、重复请求、复用和跳过。`label-match.mjs`、`label-compare.cjs` 覆盖重排、拆并、空建议、否定词和数字。
- `tests/recognition.cjs` 以本机协议端和回声端核对终稿、缺失终稿、参考隔离和旧版回查。`timing-ui.cjs` 检查留存双轨复核、控件、分页和安全导出。`model-wait.mjs` 检查繁忙时没有投递，暂停、恢复和取消均可结束。常规测试无需运行外部模型。
- `tests/label-originals.cjs` 和 `tests/label-reference.cjs` 用合成声轨与只读清单验证选题、试听、跨页勾选、原文对比、缺少来源和禁止写入。另在有授权原集的隔离实例走一遍选原声、建档、预标、核对原集、转题和回归。确认重开不会再选中已建档声轨，原文只进复核与计分，改参考后保留旧题和旧报告。
- `tests/label-volume.cjs` 用 430 行合成数据检查分批勾选、筛选外项目、200 份操作上限、进度分页与单行控制。`tests/label-queue.mjs` 另在真实隔离库检查任务变更。对照进度弹窗性能时复用同一份清单、相同浏览器和桌面宽度，分开测量布局耗时与下一次绘制。
- `node tests/insight/scope/review.cjs` 拦截所有网络请求，用合成数据先组合筛选再切页段、全批及对照版本，检查回退、重载、零结果、私有条件丢失、慢响应、导出与草稿。已登记在 `deploy/integration.sh`，无需连接日常数据库。
- `tests/label-effect.cjs` 和 `PrelabelEffectsTest` 覆盖预标效果页的证据、可比分母、首轮变化、重复来源拒绝、用途和脱敏下载。使用真实本机处理器时，另查历史上传和直接建档的批次。验证重复运行后可以回查初版，同时保持原标注不变。`tests/timing-ui.cjs` 包含全批复核、配对状态、缺侧及筛选导出。
- 真声抽检单独记录录音来源、样本顺序、规则版本、空结果、已知反例、模型版本、回放线路及适用范围。用转写分歧挑出的题可以检查复核流程，不能拿来评估总体识别水平。离线重算只改变读数，补测需按新的冻结用例重新回放。不要把调试材料放进发布包。

## V9.10 回答和补跑检查

- 运行 `./deploy/verify.sh`。若系统 Python 早于 3.11，再用能运行本机引擎的 Python 3.11 以上解释器在 `answer-worker` 运行 `python3 -B -m unittest discover -s tests`，确认摘要校验也已执行。模型和语料不随仓库提供。
- `tests/answer-ui.cjs` 使用合成录音与隔离 MySQL 验证连续复听、双轨播放、原判兼容、失效证据、脱敏表、意见版本、重开和原报告保持。`tests/retry.mjs` 用本地回环验证只补未成功项、非默认回归门槛、基线复用、同轮重采与普通补跑边界。
- 有本机模型时，另在独立库验证一次实际预标、仅确认时序、分批转用例、人工触发回归、双路实播转写、暂停与恢复。确认客户选区摘要、助手和混音、引用关系、时间边界及任务重开，分开记录未知、未完成和初筛分歧。模型更新需测旧版本冲突。用同一组对话比较功能和耗时，别把辅助意见算作独立人工准确率。
- 两种桌面主题下检查播放器在任务刷新时不重置、筛选外项目不提交、连续复听跳过不写、并发修订保留草稿、只读实录不写数据库。启用管理口令时核对授权前后访问范围。清单未授权、路径不存在或内容不符应拒绝加载。

## V9.11 续说保护检查

- `tests/continuation.mjs` 验证停顿内起声、续说时重叠、两者的边界、首声与判定点不同和缺少证据。用 `tests/model-wait.mjs` 确认只提供策略名的网关在预检时被拒绝，不建立语音连接。两者均已接入验证脚本。
- 在隔离库运行 `tests/answer-ui.cjs`，检查带续说记录的题能从停顿前合听、只听原声模式隐藏定位提示。挂载本地只读实录后，分别从两种桌面主题核对旧记录、新旧配置对照、筛选、声道和实测结果。
- 真实回归用同一批输入和评分口径。保存网关版本、执行顺序、双轨和首次判定。按策略分列抢答、漏答、迟答、双方重叠和两版都有时延的话轮，单列直接接话题。复测要另存批次，不替换首轮结果。

## V9.12 回答完整性与留出检查

- 对照 `gated_resume` 与 `gated_focus` 时核对策略列表、`resume_v2`、`focus_v1` 和 `atd_yield_v1`，缺少任意标识不能降级。运行 `RealtimeStatusTest`、`tests/continuation.mjs` 和隔离实例的 `tests/model-wait.mjs`。检查两种桌面主题里的策略提示、整句筛选、追问及复测预览。精简报告只保存已知事件和时长，不抄录网关任意文本。
- `tests/answers/quality.mjs` 和 `tests/answers/performance.mjs` 随验证脚本运行。核对内容退步与综合退步、待核分母、历史证据、最长空白和配对差值。
- 隔离实例运行 `node tests/answers/return.cjs`、`node tests/answer-ui.cjs` 和 `node tests/regression/holdout-start.mjs`。覆盖时序不改写、人工检查项、听点和标注坐标分离、旧版本、草稿冲突、首测签名与跨组并发。合成音轨仅用于执行验证。
- 用获准的多题批次在两档桌面窗口验证末行与详情同屏、键盘往返、零结果和单条搜索刷新不扩大范围、汇总数字回查与按原题复测。比较准备耗时先取同题差值再算中位数，分别报告独立自检和沿用近期自检。慢帧和预热不能从时序成绩中扣除。

## V9.12.4 专项验证

设置独立 TEST_URL 后执行 node tests/validation/contracts.mjs、node tests/validation/browser.cjs。脚本会创建合成录音、两种编码的回环任务和独立试验记录。需保持本机 SIP 与 RTP 端口空闲，不在日常实例或用户预览库运行。操作与代码边界见[第三阶段说明](docs/phase-three.md)。

## V9.15 评测分析

- `node tests/insight/scope/selection.mjs` 验证范围、去重和版本保护。安装项目既有的 Playwright 与无头 Chromium 后运行 `node tests/insight/scope/browser.cjs`。它只使用本地前端和合成数据，拦截全部网络，覆盖跨页、失效、三列、乱序及换题。`tests/insight/scope/compare.cjs` 在隔离实例以合成信号和本机回声检查三列的导出和指定遍次复测。
- `sh deploy/integration.sh` 是本机与 CI 共用的集成清单，只能对全新隔离实例设置 `TEST_URL`。设置后，`./deploy/verify.sh` 在离线检查结束时自动调用它。
- `node tests/insight/metrics.mjs` 检查不同分母、缺测、同版重试、跨版本可比性、同钟事件与抽样。`node tests/insight/flows.mjs` 只在隔离空库运行，使用合成音轨，核对双轨读取、并发修订和已存证据读回。两项分别由 `deploy/verify.sh` 及 CI 执行。
- 处理器测试见 `label-worker/tests/test_spoken.py` 和 `answer-worker/tests/test_semantic.py`，不调用外部模型。带 NumPy 的本机环境另测长音轨分窗和空白输入。
- 仅获准使用模型并确认费用后，可在 `answer-worker` 目录运行 `python3 -B -m tests.synthetic --config "$VOICE_ANSWER_CONFIG" --confirm-synthetic`。只向复核工作流发送内置的 24 对虚构转写，不读取业务库。输出包含工作流修订、题集摘要、48 条逐条结果和用量。添加 `--challenge` 仅运行另留的 12 对，并与初始题集分开报告。对照只验证这些用例，不能代替未见语音上的准确率。
- 从固定题集报告核对入口、录音定位、人工意见、过期审批、切换版本、抽样、快照和筛选导出。按 [评测分析](docs/inspection.md) 逐项核对分母与排除原因。

## V9.17 语义标注与转题

- 执行 `deploy/verify.sh` 核对排序、选区边界、旧提示、外发字段白名单、版本、费用与失败回执。设置隔离服务 `TEST_URL` 后运行 `tests/semantic/cases.mjs`、`tests/semantic/browser.cjs` 检查训练隔离、原文引用、等待后接话、同题修订、事务回滚、重复提交、刷新读回与评测草稿。用合成录音与文字，无需模型配置。
- 本机模型实测另行核对授权、用量上限和工作流修订。区分有草稿、有证据、人工核准与回答正确。任务中止后核对队列、未收回执和旧版本。不得把个人转写、模型正文、音频或真实题目标识写入代码或测试夹具。

## V9.18 版本与证据核对

- `./deploy/verify.sh` 包括 `tests/insight/scope/evidence.mjs` 和 `InspectionSourceTest`，覆盖独立输入、重复遍次、补跑、缺轨、零分母、受限模型候选与逐样点校验。
- 仅在隔离库指向的 `TEST_URL` 上执行 `deploy/integration.sh`。其中 `tests/insight/scope/human.cjs` 写入三类意见、修订要点、拒绝旧预览并重读快照。`tests/insight/scope/archive.cjs` 实跑三列两遍和三种同查 A 的组合。加 `INSPECTION_PAGES=1` 可验证超过 100 条同名记录时的跨页查找及翻页间新增。
- 对照完整报告与 `inspection=current` 时，按题目指纹、遍次、列、原始投递、原判、报告行为及计时顺序逐项校验。对照 `inspection=first` 时，用同版首轮的原判和原始投递身份。比较相同数据的首次摘要、证据就绪、请求数和解码后字节数。单纯减少返回项不能证明优化有效。

## V9.19 换题与恢复

- `node tests/planning/state.mjs` 在 `deploy/verify.sh` 运行。覆盖同名题、相对顺序、手填同名、旧草稿、投递范围、单次撤销和存储失败回滚。`node tests/layout.mjs` 检查入口可达与循环依赖。
- `node tests/planning/editor.cjs` 复用合成题库并拦截所有请求。检查迟到的覆盖、方案和预检响应，模拟停用、缺题、非法遍数、失效暂选及费用未知。`node tests/planning/paging.cjs` 检查 404 题、跨三页操作、键盘焦点和定位。
- `tests/planning/desk.cjs` 集中处理隔离浏览器和请求捕获。`node tests/planning/restrictions.cjs` 使用三列两遍合成提示音和零预留回环，只有原 C 第二遍失败。核对指定复测、仅补失败和接听保护。`node tests/planning/submit.cjs` 用 41 个同名用例核对 40 题替换、调序、方案归档与本机回声结果。方案在核对中归档时预期一次 HTTP 404。二者会写入隔离库，必须通过 `tests/support/instance.mjs` 校验 `TEST_URL`，禁止指向日常站。四项浏览器测试均登记在 `deploy/integration.sh`。

## V9.20 评测目的与可判范围

- `sh deploy/verify.sh` 运行 `PlanFactsTest`、`tests/planning/purpose/coverage.mjs` 和 `validation.mjs`。验证先后序位、原始指纹、独立输入、旧时序上限、同类对照缺口、门槛与旧确认失效。`tests/layout.mjs` 校验模块方向及入口，`tests/package.mjs` 核对静态资源。
- `TEST_URL` 仅指向新的独立合成实例。`node tests/planning/purpose/browser.cjs` 检查三列、延迟返回、失败重试、意见修订及并发占用留出组。`node tests/planning/restrictions.cjs` 逐步比对原 C 第 2 遍、仅补失败、执行与引用。`node tests/planning/purpose/consent.cjs` 在全拦截页面检查最后一次核对期间撤回授权、下调预算、修改首测保护。`node tests/planning/purpose/sources.cjs` 检查再次评测和来源明确的回归集。四项加入 `deploy/integration.sh`。仅使用本机回声与零预留合成回环。
- 从[评测前核对](docs/plan-purpose.md)实查普通选题和原错题交接。核对浅深色、键盘鼠标、仅查看的请求数、费用未知、同数换题、前后导航及新发与历史的区别。真实语料不进入测试夹具。
- `node tests/planning/purpose/matching.mjs` 是 `verify.sh` 的纯计算回归。覆盖跨批与同批分母、缺证、等量替换、两遍、零重合、反转、纯引用和部分新发。
- `node tests/planning/purpose/comparison.cjs` 仅在全新隔离库执行。使用本地回声与五段合成提示音，创建一份两路三题的历史报告，核对两批只重合一题、原 B 全部引用及进度迟到。检查摘要、展开、刷新和确认，候选不提交。共享的延迟工具在 `tests/planning/desk.cjs`。`restrictions.cjs` 另核对原 C 第 2 遍和三列补失败的界面读数。已登记在 `deploy/integration.sh`。

## V9.21 双侧复听与人工补证

- `sh deploy/verify.sh` 纳入 `node tests/insight/pairs/coverage.mjs`，核对五题集合、修订失效、重复输入、共享投递、多轮缺失、负面结论及播出完整性。
- 配置只指向全新隔离库的 `TEST_URL` 后运行 `sh deploy/integration.sh`。`tests/insight/pairs/` 下 `fixture.mjs` 生成合成通话，`workspace.cjs` 约束浏览器请求。`pairing.cjs` 读回五题、失败重试与快照，`semantic.cjs` 验证原题核准和并发，`conflicts.cjs` 验证版本漂移，`variants.cjs` 核对多轮、三列、重复遍次与引用，`late.cjs` 控制请求时序，`audio.cjs` 核对无声、长空白、缺轨与恢复。
- [操作与统计口径](docs/inspection.md#同题双侧复听与人工补证)按原报告、稳定清单、实际投递与需答轮分别核验。写入测试只能使用独立合成数据。重启同一隔离实例后再读版本、两侧进度、快照和名单，检查没有重发写入或发起额外处理。

## V9.22 采集与播放

1. `./deploy/verify.sh` 执行 Maven、`tests/playout/evidence.mjs`、模块检查和资源核对。以 `CaptureVectorsTest` 验四组虚拟帧，以 `DownlinkBalanceTest`、`ReplyProtocolTest`、`PlayoutCutoffTest`、`StreamDeliveryTest` 验证队列、协议、并发与最后一拍。`SyntheticDownlink` 只组织注入，不提供预期值。
2. 按本文开头启动空白隔离库和合成实例，配置 `TEST_URL`，再执行 `sh deploy/integration.sh`。`tests/playout/protocols.mjs` 走回环 TCP、WebSocket、真实提交、异常、非对齐分包与 WAV 读回。`tests/playout/browser.cjs` 核对报告、时间轴、实际下载、原列、暗色键盘返回和盲评。协议源只监听本机随机端口，独立于外部模型。
3. 另做真实时钟对照。使用同机、同源、同样点和同规则，核对发送时刻、相邻间隔、源端接收、录音哈希、事件覆盖、开销及结果体积。再用重启过的隔离应用与数据库读回原投递。虚拟帧不能证明实时调度性能。参见[采集与播放](docs/playout.md)。

### V9.22.1 损坏摘要
`node tests/playout/damaged.mjs` 在 `deploy/verify.sh` 执行。逐项核对清除触发者、受影响回答、真实零帧、异常中断前缀与非整帧截止。浏览器回归须在隔离实例分别改变报告或单通的响应副本，核对有效字段、定位按钮、原轨与实际下载，最后撤去模拟再读。

### 媒体重放与回归

- 参见[工程验证使用说明](docs/media-replay.md)。开发和集成仅在专用、空白的合成库操作。测试不需要评审模型或外部接入。
- `./deploy/verify.sh` 运行 [Java 确定性、协议、边界与恢复用例](backend/src/test/java/cn/voicelab/replay)，并用 [模块检查](tests/media/modules.mjs) 验证 ES 模块解析和异常菜单覆盖。重复执行保留在 `backend/target/media-repeat.jsonl`，过程依据在 `backend/target/replay-evidence`。
- `sh deploy/integration.sh` 在已有隔离实例验证[工作台和命令](tests/media)的任务、首差、重试与桌面操作。使用 TEST_URL 指定隔离实例，NODE_PATH 指向已安装 Playwright 的依赖位置。自定义浏览器使用 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH。可指定 MEDIA_OUTPUT 留存本地测试材料。不要把测试连接指向日常服务。
- 创建和复制场景共用 [校验与键盘保存](tests/media/scene-tools.cjs)，每次保存只发一次校验。截图复用该次结果。用 [受控响应测试](tests/media/validation.cjs) 在校验返回前检查旧结果失效、焦点移动、草稿变更和失败恢复，避免把旧预览仍可见当成新请求完成。
- 按[命令说明](docs/media-replay.md#回归入口)运行已有集合。程序键、规则、输入应分别核对。负对照通过复制源码在隔离区构建，禁止提交故障分支到产品代码。

## V9.24 固定流程拨测与工作页签

- `./deploy/verify.sh` 包含固定帧表、地址许可、分离媒体、越限、观察窗、工作日、跨日、夏令时及本机设计适配器测试。另核对模块依赖、入口、V23、V24 和 V25 迁移、权限继承、测试发现、CI 和 JAR。Python 设计适配器独立部署，不打入 JAR。
- 仅在空白隔离库、独立端口、无真实线路和外部模型配置的进程上运行集成。应用环境使用 `VOICE_PROBE_MANUAL=true`、`VOICE_PROBE_SCHEDULE=true`、`VOICE_PROBE_ALLOW=127.0.0.1` 和 `VOICE_PROBE_TIMEOUT_MS=8500`。保持 `VOICE_PROBE_STUDIO` 及原电话外拨地址为空。客户端设置指向隔离实例的 TEST_URL 和 `PROBE_TESTS=1`，再执行 `sh deploy/integration.sh`。这会创建合成素材、许可和回环会话，禁止指向日常实例。可用 PROBE_SHOTS 指定已创建的截图目录。
- [拨测集成脚本](tests/probes)将回环对端、请求、日历输入和桌面操作独立为夹具。single 与 signalling 验证音频、幂等和 SIP 竞争，contracts 与 schedule 核对地址、发布、历史查询和授权，browser、legacy、exclusive、retention 验证双窗口、慢响应、播放权、原报告、麦克风、监听与标注。records 与 return 验证同一快照的实际下载、断线恢复、短号、退出筛选和两种桌面、两款主题的键盘返回。waveform 验证可读实录与波形异常分离。新增脚本同步登记到集成入口。
- 受控故障、重启、跨进程互斥和性能测量需另设隔离库。比较相同输入、编码、启停点与查询负载，保留原始时刻、传输摘要和分母。回环结果不能证明现场互通或模型回答质量。
- 时序验证要在一致的同机条件交错比较每批请求。区分写出、对端实收、未写出与导致中止的保护时点。按计划帧号计算发送偏差的 P95、P99、最大值与越限次数。核对成功写出前后及挂断边界，禁止缩短保护判据或补发。macOS 包与 Java 通用包的差别见[升级说明](docs/deployment.md#v9242-升级)。

### 固定拨测双时钟复验

使用运行包及 Java 21，固定拨测授权限本机合成回环。构建检查包含媒体模块边界、提前到包与实发留证。集成清单内 records.cjs 覆盖越限筛选、下载和未提交条件。分开启动默认和 `-Dvoice.probe.javaClock=true` 两个专库实例，各自使用独占信令与媒体口。可在父进程追加 `-Dvoice.probe.mediaTrace=true`，将每通媒体 JVM 的 GC、安全点、UTC 与进程号记入标准错误。分列独跑和同机并行，保存未拨出、失败前缀、收到的包和统计上界。父进程暂停不应阻断已授权的实发。媒体进程自身越限仍须立即停止。
