# V9 后端与运行边界

工作台接收浏览器提交的不可变评测计划。MySQL 保存队列、每次执行和所有音轨。Java 既调度实验，也在需要时直接处理话轮和电话。语音识别、文本生成、合成模型仍由用户选择和提供。

```mermaid
flowchart LR
  UI[网页] -->|预检和提交| API[Spring MVC]
  API --> Q[(MySQL 任务与结果)]
  Q --> W[后台执行器]
  W --> P[固定回放]
  W --> T[SIP 与 RTP]
  P -->|电话评测| T
  P -->|直接评测| C[会话]
  T <--> C
  C <--> V[内置话轮控制]
  V <--> S[识别、文字、合成服务]
  C <--> A[已有流式语音系统]
  C --> M[事件、声音、逐轮测量]
  M --> Q
  Q --> API
  API -->|进度、报告、复听| UI
```

[内置级联的网关预设](../backend/src/main/java/cn/voicelab/systems/LocalCascade.java)在新会话首次投递前检查三个工作流，共用一个配置版本。每段请求和回执都要核对型号、服务和版本。外部被测系统使用登记时选定的业务协议。历史目标、预标处理器和用户选择的离线识别器均保留原身份。

## 从提交到复听

| 环节 | 归属 | 保证 |
| --- | --- | --- |
| 上传 | [library](../backend/src/main/java/cn/voicelab/library/) 和 [audio](../backend/src/main/java/cn/voicelab/audio/) | 每题固定音频、输入方式、停顿、指令和预期。根据内容摘要去重 |
| 接入 | [systems](../backend/src/main/java/cn/voicelab/systems/) | 保存版本，限制目标地址，真实模型接口不接收评分规则 |
| 预检 | [Planner](../backend/src/main/java/cn/voicelab/jobs/Planner.java) | 核对版本、能力、输入、线路、遍数、预留费用，返回计划摘要 |
| 提交和领取 | [jobs](../backend/src/main/java/cn/voicelab/jobs/) | 在事务中写入计划和通话行。请求号唯一，重复提交返回原任务。按数据库锁串行使用媒体资源 |
| 会话控制 | [control](../backend/src/main/java/cn/voicelab/control/) | 按 20 ms 采样推进。级联以语音能量和静音时长判断话轮，识别、生成、合成异步运行。确认插话后取消旧代次，只有已播完的回答进入历史 |
| 电话 | [phone](../backend/src/main/java/cn/voicelab/phone/) | 独立实现测试主叫和被叫。信令、收包、发声证据分开记录 |
| 分析 | [evaluation](../backend/src/main/java/cn/voicelab/evaluation/) | 保存客户、助手与混合 WAV。按同一输入和遍数配对，失败和人工意见均不覆盖先前记录 |

一次实验用一个批次，批次中的每通固定版本、输入和轮次。多版本轮换顺序以减小预热偏差。多个提交可以排队，单个数据库默认同一时刻只有一个执行中的媒体任务。网页关闭不取消任务。状态由后端维护。

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> RUNNING
  QUEUED --> CANCELLED
  QUEUED --> PAUSED
  RUNNING --> PAUSING
  PAUSING --> PAUSED
  PAUSING --> STOPPING
  PAUSING --> INTERRUPTED
  PAUSED --> QUEUED
  PAUSED --> CANCELLED
  RUNNING --> STOPPING
  STOPPING --> CANCELLED
  RUNNING --> COMPLETED
  RUNNING --> PARTIAL
  RUNNING --> FAILED
  RUNNING --> INTERRUPTED
```

服务重启后，队列中未领取项继续，已暂停的任务保留暂停状态。正在运行的批次一旦失去执行器，恢复时标记中断。未完成的通话不会静默重拨。复测会新建任务，需要重新预检并核对所有将执行的版本和遍数。旧记录可继续查看。

## 指标口径

- 单版和多版的原声使用同一份输入，按用例指纹与遍数配对。复用历史基线时，A 直接引用原通话。内容命中基于末轮文本规则，有声音不等于内容正确。没有文本判据的记录只计时序，缺证据显示未知。
- 首声等待按客户有效语音结束到助手首个有效发声计算。V9 使用 20 毫秒帧，有原始句末标注时按标注计算。负值为抢答，超过 3 秒标为慢。首声 P95 用共同有值且非负的有效话轮线性插值，标明分母。
- 插话停声从第二段有效起声到旧回答音轨末声。未真正重叠时单列；尾音判断受音量和短暂静音影响，需要复听。附和被撤回时保留误停标记。语音指令、生成文字和听到的声音应分别复核。
- 离线示例、固定回放、自然来电分别统计。历史 V8 报告保留当时的算法结果。V9 使用自己的音频和时序规则，不能直接将新旧批次混为同一次实验。V9.1 保留默认的能量判定，级联可选基于识别置信度和文本规则的句末判断、短附和复核、预调用和首句预合成。相关实现独立于其他中控工程。

## 接口摘要

所有地址均相对于部署的应用路径。浏览器先请求 `GET api/bootstrap`，后续写入带上当前实例的 `X-Voice-Token`。受限管理操作另行验证 `X-Voice-Admin`。

| 请求 | 结果 |
| --- | --- |
| GET api/health | 数据库可达性及应用版本 |
| POST api/samples | multipart 录音和评测条件 |
| POST api/targets | 创建一个系统版本 |
| POST api/preflight | 校验并返回计划、披露与摘要 |
| POST api/jobs | 核对摘要和授权，返回 HTTP 202 与任务号 |
| GET api/jobs、GET api/jobs/{id}?candidate=B | 任务进度和指定候选的对比详情 |
| POST api/jobs/{id}/cancel | 停止排队或执行中的任务 |
| GET api/audio/{id} | WAV，支持范围读取 |
| POST api/runs/{id}/review、POST api/sets | 保存复听意见和题集 |

[请求示例与故障用例](../tests/contracts.mjs) · [MySQL 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html) · [Spring 调度](https://docs.spring.io/spring-framework/reference/integration/scheduling.html)

## V9.1 扩展模块

- 固定评测由 `jobs.Schedule` 展开明细。逐项补跑使用原通话编号定位，预检和领取时均以原计划重新验证录音、版本、轮次和线路。新通话与复用的旧结果分别统计。费用授权覆盖本次实际选择的执行项。
- `lab` 的自然会话与录音裁判记录在独立表中，与固定任务共享调度锁。关闭网页后对练和裁判可继续，麦克风输入需页面保持连接。运行时的媒体缓冲在内存里，完成后的音轨、事件、计划及状态在 MySQL。失去执行器时标记中断，不自动恢复实时代次。
- `reports` 读取完成的批次、配置与旧报告。验收快照、盲评组、抽样清单和复演报告独立存档。逐轮意见与标注分别追加版本。网页展示聚合指标，按需请求音频，不交付原始数据库。
- `library` 管理题目、基准索引和留出分组。`labeling` 管理标注版本和训练导出。`phone` 处理 SIP、RTP 和不联网的离线抓包分析。只在 Web 层处理浏览器授权。
- 前端路由入口为 [main.js](../frontend/src/main.js)。语料、验收与自然对话分别由 catalog、analysis、lab 子目录负责。共用播放器与脱敏导出在 shared。麦克风录音处理器使用独立 AudioWorklet 模块。网页按相对路径访问所有接口。

[工作流与数据口径](workflows.md) · [迁移格式](migration.md)

## V9.2 的查询和提交约定

- GET api/tasks 支持 scope、offset、limit 参数。ALL、ACTIVE、FIXED、LIVE、DEMO、DUPLEX、MIC、JUDGE 分别对应全部、运行中及各任务类型。GET api/bootstrap?unified=true 获取前 300 项与可见的进行中数量。仅授权访问返回实验摘要，不返回实验计划。原 api/jobs 仍单独提供固定任务、来电和示例。
- POST api/tasks/lookup 用 requestId、experiment 定位已经接收的任务，实验查询需管理授权。查询不启动任务。POST api/materials/preview 与 prepare 使用同一套配对展开逻辑，前者只读返回最终原题范围。
- POST api/compare 返回 revision。门槛 gate 可增加 assessment（CONTENT 或 TIMING）和 hearingPolicy（STRICT 或 COVERAGE），默认取前者。POST api/decisions 发送 title、原始 request 及返回的 revision。缺失、参数改变或底层意见有更新时返回 409，需重新展示报告并确认。GET api/decisions/{id} 保持旧快照的原始内容。
- reports.ReviewEvidence 聚合逐轮意见和盲评裁决，快速复听单独保留。BatchSource 在读取时计算本次独立输入，保留 vl_sample.fingerprint 和旧批次原配对键。当前发布不改变录音、评分引擎版本及数据库结构。

## V9.3 批量准备和续测

| 请求 | 行为与边界 |
| --- | --- |
| GET api/bootstrap?unified=true&compact=true | 浏览器取得 20 个近期任务和用于选题的录音引用、时长，不下载预期、指令、题目指纹。省略 compact 保留完整响应 |
| GET api/tasks | 可叠加 `q` 匹配任务名、编号、目标或版本，以及 `state` 匹配具体状态或 `ISSUE`。每行带筛选后的合计 matched |
| GET api/activity?job={id} | 按访问权限计算进行中、暂停数量与进度摘要。job 可省略。浏览器只在摘要变化时更新当前列表或报告 |
| POST api/jobs/{id}/pause | 固定回放排队时直接暂停。执行时先进入 PAUSING，到下一通领取边界转为 PAUSED |
| POST api/jobs/{id}/remaining | 检查原任务和当前版本、线路、授权，按未执行的通话返回数量、预留金额、披露和 revision |
| POST api/jobs/{id}/resume | 接收 revision 与 authorized，核对后按原提交时间排队。外发计划需管理授权与重新确认，过期修订返回 409 |
| GET、POST api/recipes | 读取活跃方案、按 `archived=true` 查归档或以 `{name,input}` 保存普通固定评测。写入需要管理授权 |
| GET api/recipes/{id}、POST api/recipes/{id}/state | 读回草稿和版本变化提示。管理员使用 `{archived:true}` 归档或 `false` 恢复 |
| POST api/compare、POST api/decisions | 对比请求可设置 `range=FOLLOWUP` 或默认 `ALL`。仅原批次指定版本和直接复测子任务可使用 FOLLOWUP，且每个输入指纹与遍次必须出现在来源中 |

[BatchControl](../backend/src/main/java/cn/voicelab/jobs/BatchControl.java) 与 [Dispatcher](../backend/src/main/java/cn/voicelab/jobs/Dispatcher.java) 在领取下一通、请求暂停和恢复时锁定同一任务行。每次只在短事务内决定能否执行。音频处理在锁外进行。恢复不修改原任务号、原通话、预算或授权，不重做已完成或已失败的通话。按原执行顺序保留连续失败保护。停掉已暂停任务会取消剩余行。

[Recipes](../backend/src/main/java/cn/voicelab/jobs/Recipes.java) 使用 vl_snapshot 的 recipe 与 recipe_hidden 类型，只存固定选择、版本展示名和核对所需的规则及线路摘要。方案没有连接配置、预算、请求号或外发同意。复用只生成草稿。没有新增数据库表，也未更改音频采集规则。回退到旧程序前需先处理仍在暂停中的任务。

[TaskFeed](../backend/src/main/java/cn/voicelab/jobs/TaskFeed.java) 负责统一任务的只读投影，包含实验摘要的请求仍检查管理权限。前端 [tasks](../frontend/src/tasks/) 负责检索、续测和方案。批量导入由 [catalog](../frontend/src/catalog/) 解析清单并逐条调用已有录音接口，单文件失败不会撤销其他成功项。

[ArchivedBatches](../backend/src/main/java/cn/voicelab/reports/ArchivedBatches.java) 只在当前比较请求内复用原题映射和报告解析结果。旧版录音按批读取。进程中仅缓存启动导入后只读的历史批次选项。若在服务外另行导入归档，需要重启服务刷新选项。验收修订绑定比较范围、行和听评。脱敏报告在浏览器内生成，不调用目标系统。

## V9.4 回归计划与 V9.5 趋势

[回归模块](../backend/src/main/java/cn/voicelab/regression/) 负责计划、修订、授权和轮次。每个运行保留当时的版本、基线、原始遍次、输入指纹、规则、线路和费用预留。[V6 迁移](../backend/src/main/resources/db/migration/V6__regression.sql) 增加六张表。音频、任务执行和听评继续使用原表。新老版本的任务都可参与查询。观察系列使用 `vl_snapshot` 的 `trend` 类型，与验收快照分开。

```mermaid
flowchart LR
  UI[网页试算与确认] --> P[固定计划修订]
  P --> E{手动 / 到点 / 新版本}
  E --> R[按计划与事件去重]
  R --> A{检查范围与授权}
  A -->|等待| W[站内待办]
  W -->|本轮确认| A
  A -->|已确认| J[固定评测任务]
  J --> G{逐通检查}
  G -->|允许| M[原媒体执行器]
  G -->|阻止| S[记录中断原因]
  M --> T[任务结果]
  S --> T
  T --> C[自动报告与修订]
  T --> D[版本趋势与逐题矩阵]
  D --> L[复听与勾选]
  L -->|主动预检| J
```

[RunQueue](../backend/src/main/java/cn/voicelab/regression/RunQueue.java) 锁定计划后核对事件、修订和有效范围，预留与原任务入队在同一事务。重试以计划与事件为唯一键。首版采集只建一个任务。引用基线时每个候选独立建任务，重采时使用原多版本执行器。领取新通话前 [RunPermission](../backend/src/main/java/cn/voicelab/jobs/RunPermission.java) 在短事务内核实授权，媒体发送不持有数据库事务。

[RunReports](../backend/src/main/java/cn/voicelab/regression/RunReports.java) 等待所有子任务结束，使用原比较逻辑生成自动报告。摘要包含当时生效的听评修订。存储或统计失败可以只重算。冻结的比较与当前趋势引用相同的通话，前者保留原意见，后者使用最新意见。

[TrendAnalysis](../backend/src/main/java/cn/voicelab/reports/TrendAnalysis.java) 使用真实批次和版本行识别来源，严格分段，按用户选择确定顺序。允许一次选择 1–100 条记录，含所需参照在内最多加载 60,000 个题次。每段的文字和话轮直接从明细取交集，两版差值按该对另取交集。原 `api/compare` 保持 2–5 路。具体口径见[趋势指南](trends.md)。

| 接口 | 用途 |
| --- | --- |
| `GET/POST api/regression-plans`、`POST api/regression-plans/preview` | 查看、保存计划修订、试算。试算不会执行任务 |
| `POST api/regression-plans/{id}/state`、`/grant`、`/revoke/{grant}` | 切换计划状态、限次授权、撤销 |
| `POST api/regression-plans/{id}/runs`、`GET api/regression-plans/{id}/runs/{request}` | 手动运行或仅按原请求号查回 |
| `POST api/regression-plans/{id}/preview-version`、`/versions` | 试算新版本、加入本轮 |
| `GET api/regression-runs`、`GET api/regression-runs/{id}` | 历史、待办与本轮原任务 |
| `POST api/regression-runs/{id}/confirm`、`/cancel`、`/recompute` | 确认或取消待发轮次、重算自动报告 |
| `GET api/regression-runs/{id}/reports/{version}` | 读取指定修订 |
| `GET api/trends/options`、`POST api/trends` | 获取可选范围、只读重算趋势 |
| `POST api/trends/series`、`GET api/trends/series/{id}` | 保存或重开指定顺序、范围和参照 |

## V9.6 标注与时序题

1. [LabelApi](../backend/src/main/java/cn/voicelab/web/LabelApi.java) 复用管理授权。[LabelSources](../backend/src/main/java/cn/voicelab/labeling/LabelSources.java) 处理新分轨和自有通话，[Labels](../backend/src/main/java/cn/voicelab/labeling/Labels.java) 持有追加式标注版本及训练导出校验。网页从 catalog/labels 进入 [labeling](../frontend/src/labeling/)。
2. [V7](../backend/src/main/resources/db/migration/V7__label_assistance.sql) 将预标请求、每段建议及来源关联分别写入 vl_label_task、vl_label_chunk 和 vl_label_case。请求号和录音唯一。Dispatcher 取得媒体锁后优先处理评测。没有评测可领取时才处理下一份预标。计算期间不持有标注事务，逐个片段与进度原子提交。中断后由人继续相同任务，校验配置和分段指纹。
3. [LabelEngine](../backend/src/main/java/cn/voicelab/labeling/LabelEngine.java) 在 Java 内处理能量分段，或通过私有 Unix 套接字给[本机处理器](../label-worker/server.py)发送语种、已处理数和 PCM。后者只返回模型与分段信息、对侧发声区间及候选片段。Java 校验时间、数量和文字后生成待审建议。只在基版未变且无任何片段的记录上首次填充，否则保存在对照记录中。页面以定时查询同步进度，未保存表单不会自动刷新。
4. [LabelCases](../backend/src/main/java/cn/voicelab/labeling/LabelCases.java) 核对用途、版本、人工动作与原声，生成预览摘要。保存时加锁重算，调用 Library 按原有指纹去重，冻结回放判据、同源组和标注出处。来源及备注不进入题目配对键。用例复用已有评测预检与授权。
5. [LabelWindow](../backend/src/main/java/cn/voicelab/evaluation/LabelWindow.java) 在测量侧读取 labelEvent v1 和实际播报帧，回放侧仍按原速发送选定的客户音频。原有非标注题不启用此判据。判定区间、实播证据与不确定结果见[标注操作](labeling.md)。

## V9.8 质检、校准与应用边界

以一次盲审为例。[ReviewCatalog](../backend/src/main/java/cn/voicelab/labeling/quality/ReviewCatalog.java) 汇总最新版本并合并有关联的来源。[ReviewRounds](../backend/src/main/java/cn/voicelab/labeling/quality/ReviewRounds.java) 抽取并锁定原始版本、片段、音频窗口和复核对象。相同抽审请求号可查回任务。独立入口另行加载，主工作台的材料、任务或答案不进入该页面。

[ReviewDesk](../backend/src/main/java/cn/voicelab/labeling/quality/ReviewDesk.java) 在服务器裁切 PCM。提交号绑定席位、当前样本、阶段及复核代号。话轮初判只交付到判断点的声音，初判成功后才发放带后文的窗口。两席完成并锁定后才显示分歧和对照材料。第三人裁决只写独立意见，带回工作区需再次核对原件版本。初判、最终判断和裁决分别追加，打开页面至提交的间隔不能当作净人工工时。

[DisputeReplay](../backend/src/main/java/cn/voicelab/labeling/DisputeReplay.java) 使用评测执行器的媒体锁，在通话之后、普通预标之前领取单个请求。数据库只在领取和结果保存时更新。复判只接受本次任务认可的前缀或完整授权窗口、语种和处理方式，不接收参考结论。中断不重发，裁决完成后跳过仍在排队的任务。结果不写入两席意见。

[策略服务](../backend/src/main/java/cn/voicelab/labeling/quality/PolicyService.java) 只处理内部字段。[证据核对](../backend/src/main/java/cn/voicelab/labeling/quality/Evidence.java) 按语言、场景、音质、来源、字段、模型和规则版本区分策略。模型及软件版本摘要在合并本次分段信息前计算，单份录音的断点指纹另存。旧任务缺少模型版本就不能参与放行。启用必须通过证据核验和显式确认。新增预标完成后才尝试应用，失败保留机器草稿。入选项独立保存，读取时重查当前策略、样本和版本。抽检异常时撤回本组，下一轮不复用已抽过的组。

[人工审核记录](../backend/src/main/java/cn/voicelab/labeling/ReviewScope.java) 按时序、文本和完整审核追踪。机器采纳无法授权转题或训练。识别题参考只用于测量端，按最终 ASR 文字计算标准化字符级编辑距离。没有最终识别文字转复听，不能凭回答或纯时序认定识别命中。既有题保持自己的配对指纹和原判据。详见[操作和适用限制](label-quality.md)。

## V9.9 原声到回归

1. [原声导入](../backend/src/main/java/cn/voicelab/labeling/MaterialLabels.java) 在预览和落库时核对选择、来源版本与音频摘要。只建评测标注，不扩展到配对原题。预标器不读取基准答案。
2. [预标执行](../backend/src/main/java/cn/voicelab/labeling/LabelRunner.java) 按任务领取和断点逐段提交。[离线处理器](../label-worker/server.py) 按提交、语言和模型身份决定是否复用。中文可多听起点以前的声音，原片段与转写窗口分别记录。双窗口补检还要求可对照的字词定位，不生成句尾得分。预标和后处理版本进入续跑指纹及策略核验。
3. [连续复核](../backend/src/main/java/cn/voicelab/labeling/TurnGuide.java) 从待核候选读取停顿、上下文和对侧声音，使用 [SignalEdges](../backend/src/main/java/cn/voicelab/labeling/SignalEdges.java) 给出邻近位置，不更改机器原件。转写校对按片段提交。浏览器只在队列中记编号、位置和版本。详细表单的临时草稿另行管理。
4. [批量转题](../backend/src/main/java/cn/voicelab/labeling/BatchCases.java) 调用单题的预览、签名和写入逻辑。题目与标注版本、片段、原声选区关联。确认用途、同源和盲审状态在服务端核对。改变等待范围或是否加测接话会产生不同判据，独立输入仍按实际回放条件统计。
5. [实时接入](../backend/src/main/java/cn/voicelab/systems/RealtimeStatus.java) 在送音前等候本机网关空闲，可中断。等待上一会话释放的时间与助手首声延迟分开。排队超时或握手失败保留未完成项。
6. [时序判定](../backend/src/main/java/cn/voicelab/evaluation/TurnTiming.java) 同时用于新回放和[双轨复核](../backend/src/main/java/cn/voicelab/reports/TimingReview.java)。后者先核对轨道长度、观察窗口和实际客户输入是否与冻结选区一致。只能按保留的输出解释时点变化。识别题由[终稿复核](../backend/src/main/java/cn/voicelab/reports/RecognitionReview.java)读取冻结的参考原话和通话结果，沿用测量端的字符规则。参考只在管理端按需读取。
7. [原集文字](../backend/src/main/java/cn/voicelab/labeling/MaterialReferences.java) 只在用户核对时读入。先查音轨、来源范围和原题版本，提交时重新核对签名与当前版本。整轨转写独立于机器候选，保留核对依据。声轨选择接口仅提供编号、分组、时长及试听所需的标识。
8. [本机识别](../backend/src/main/java/cn/voicelab/systems/LocalRecognition.java) 通过共用的本机连接发送标注语种、运行版本和单声道选区。登记和运行各查一次身份。[识别进程](../label-worker/recognition.py) 只返回本次终稿和处理证据。分段路径在 Java 端再次核对各区间与原始 PCM，不准遗漏非零样点。
9. [识别统计](../backend/src/main/java/cn/voicelab/reports/RecognitionMetrics.java) 仅从冻结判据和有效终稿生成字符数、编辑数和题次。比较与趋势复用各版及共同题次的分母。历史快照中缺少的字段维持未知。识别题没有助手起声，不计入时序分母。
10. [预标效果](../backend/src/main/java/cn/voicelab/labeling/PrelabelEffects.java) 按请求读取原始候选与唯一原集参考。历史上传仅凭相同音轨作只读对照，不能获得原文保存签名。[字符比较](../backend/src/main/java/cn/voicelab/common/TranscriptScore.java) 由标注、回放判定及报告共用。调用方分别选择证据及有效分母。前端的 `labeling/transcript/evidence.js` 共用回听和文字高亮。

## V9.10 实播与回答复核

1. [ReplyCapture](../backend/src/main/java/cn/voicelab/evaluation/ReplyCapture.java) 控制接话题何时停止采集。`captureReply` 和 `finishPending` 随冻结判据进入指纹。`LabelWindow` 只接收原评分窗口内的有效发声帧。重算时沿用旧判据，延长的声轨和播放事件留给复听。
2. [AnswerSources](../backend/src/main/java/cn/voicelab/answers/AnswerSources.java) 只接收实际通话编号。沿用基线和补跑时追到原始记录。核对标注版本、用途、语言、声道摘要、选区指纹、实际时长和选区外静音。[RecordedTracks](../backend/src/main/java/cn/voicelab/evaluation/RecordedTracks.java) 共用双轨校验。能量检测使用 20 毫秒去直流帧，100 毫秒内至少三帧有效值达到 100，提示检出持续声音。
3. [AnswerApi](../backend/src/main/java/cn/voicelab/web/AnswerApi.java) 的读取与写入都要求管理员。`answers/batch` 返回按题配对的紧凑记录，不拉整份事件日志。`scan` 和 `preview` 每次不超过 24 通，`status` 和 `pulse` 每次不超过 120 项。`start` 重验录音和模型摘要。`control` 校验版本，跳过已经变化的项。人工意见 `review` 使用通话行锁和版本检查，旧意见不覆盖。
4. [AnswerTasks](../backend/src/main/java/cn/voicelab/answers/AnswerTasks.java) 共用 `Dispatcher` 的媒体锁，既有通话、标注和复判优先。每组最多 48 个序号，转写、应答关系、必要时再次核对话题，逐阶段保存。每次领取后重新检查原证据。停止或异常退出后，已完成声道按音轨、角色、语种和转写器摘要复用。中断项要明确继续。
5. [GPT 回答初筛](../answer-worker/) 仅接收双方转写、截尾标志和阶段控制字段。Java 通过私有 Unix 套接字联系复核进程，后者核对配置、指定型号和网关版本。提交或继续前需确认文字外发，转写数据经 `eval.judge.gpt` 复核。受限结构只允许固定类别。提示式文本、缺失和矛盾证据保留不确定性。第二次核对与两路转写均不增加独立投票数。只读实录经独立配置挂载，语音依据不进入写接口。
6. [回答复核前端](../frontend/src/analysis/answers/) 的 `desk` 管理筛选和页面生命周期，`data` 合并同一录音的版本，`detail` 与 `player` 分离以避免轮询打断声音，`listen` 支持隐藏提示连续复听，`actions` 与 `follow-up` 负责批量提交、审阅和复测草稿。进度请求只发送活动任务号，状态未变不重绘。
7. [RunReports](../backend/src/main/java/cn/voicelab/regression/RunReports.java) 从按项补跑的父任务查回归轮次与原有门槛。沿用基线和同轮重采复用生成回归报告时的配对规则。`regression-recheck` 只给比较条件，按最新证据调用既有 `compare`。原回归轮次不重写。

## V9.16 导航、目录和旧记录

- [侧栏](../frontend/src/shared/navigation.js)负责分组、权限、选中项和面包屑。[主入口](../frontend/src/main.js)保留 V9 任务和 V8 原件的独立路由。`#archive` 回到总览。日常的 `GET api/batches` 和 `GET api/trends/options` 传 `includeArchive=false` 跳过旧版目录。省略参数时沿用原接口行为，显式引用旧批次的只读快照继续可用。
- `GET api/labels/inbox` 复用标注管理员授权，只返回 `total` 与 `pending` 两个录音数。最新版本只要有任一段未处理就计入待处理，未分段的录音不计入。与标注列表共用已处理状态。
- `GET api/materials` 的 `facets` 按套件、分组、语种、来源版本和录制方式分组。客户端汇总 `n`、`audio`、`clips` 和 `review`，分别表示题目、含原声题目、音频段和待复核题目。前端[公开来源](../frontend/src/catalog/benchmark-sources.js)提供介绍和外链，[分组译名](../frontend/src/catalog/benchmark-groups.js)只影响显示，筛选仍传原始代码。
- `bootstrap.targets[].voiceRoute` 来自已有的适配器识别逻辑，取值为 `JAVA_ATD` 或 `GPT_LIVE`，其他系统省略。两个配置页使用[同一目录](../frontend/src/shared/voice-routes.js)，不删减全局版本表，报告仍可显示停用版本。访客拿不到连接配置。

## 固定直连回放的采集证据

STREAM 和 FISH 各自解析回调，经公共下行队列把转换后的样点交给录音器。计量独立于判分，只有助手轨追加成功才确认写入。原结束条件触发时先封存，再关闭连接。通后随原通话追踪保存，报告和时间轴用相同规则检查与脱敏。详见[样点口径、同步和版本边界](playout.md)。

## 受控媒体事件重放

[媒体重放与自动回归](media-replay.md)在原媒体路径上增加可选观察器。协议与发送时钟保持原职责，合成场景和真实本机回环只依赖媒体及接入模块。实验任务与原任务共享互斥调度，使用专用表维护输入修订、原投递、证据、已保存对照及领取状态。正式通话不采集全量协议包。按媒体动作检查点恢复与合成变体独立执行，不更新原始验收结论。

## 固定流程拨测与工作页签

[操作、规则和部署边界](fixed-probes.md)适用于 V9.24。工作台与唯一数据源常驻主进程。固定拨测按通启动同包、同 JRE 的独立媒体 JVM。调度按当前数据库的命名锁与原评测、监听和媒体重放互斥。旧投递与评分表不承载新拨测。

| 模块 | 责任和依赖 |
| --- | --- |
| `systems/probe` | 规范地址、部署线路、准入与可选的文字设计服务。只有设计入口调用起草和合成 |
| `library/probe` | 素材和来源、草稿冲突、不可变版本、编译后的 PCM 与检查窗。只依赖库、通用校验和音频层 |
| `phone/FixedDial`、`FixedMedia` | 使用逐通路由。只向指定下一跳发送信令，协商只接受登记媒体 IP。收发缓冲和传输标识按通隔离 |
| `evaluation/fixed` | 单调时钟驱动固定帧表，按已送帧和有效接收计算检查点。上报有界事件与只读进度，媒体循环不查库、不调用模型 |
| `jobs/probe` | 绑定、短时确认、幂等受理、逐通预留、最终核对、归档与恢复。经原 Dispatcher 入场，分轨提交后再生成派生材料 |
| `regression/probe` | 计划修订、独立许可、日历预览与到期扫描。水位和唯一时点在同一事务提交。经任务层交付，不能直接拨号 |
| `reports/probe` | 查询条件、双向游标、同范围统计、脱敏导出、逐通证据投影 |
| `web/probe` | 地址、设计、拨测、排期接口共用管理权限和严格输入校验。新素材不通过原通用音频摘要接口寻址 |

所有新业务接口位于 `/api/probes`。读取采用 GET，命令及带内容的预览采用 POST。写请求沿用原来源、会话令牌与管理权限。控制器按能力分组，字段以各自请求记录为准。

- 地址、线路及流程使用 `targets`、`targets/parse`、`targets/{id}/revisions`、`lines`、`clips`、`clips/import`、`flows`、`flows/drafts`、`flows/preview`、`flows/listen`、`flows/publish` 与 `flows/{id}/revisions/{rev}`。设计服务在 `flows/studio`、`flows/draft` 和 `flows/synthesize`。
- 单通用 `preflight` 取得短时确认依据，`requests` 受理，按键查询或按请求号访问 `requests/{id}` 和 `requests/{id}/stop`。任务状态独立于通话结果。进入可能发包窗口前将发送意图和通话号一并提交。所有权中断时仅退回确定尚未进入该窗口的预留。
- 排期用 `plans/instant` 校验本地时刻，`plans/preview` 计算上界和时点，`plans` 保存，`plans/{id}/enable`、`pause`、`terminate` 变更许可，`plans/{id}/triggers` 查询运行日志。
- 列表、增量和导出用 `calls`、`calls/upper`、`calls/export`。详情、事件、声道和重建用 `calls/{id}`、`calls/{id}/events?after=N`、`calls/{id}/tracks/{role}` 与 `calls/{id}/rebuild`。增量按同通事件序号衔接，重开时可从零读回。

前端 `workspace` 维护页签 ID、对象键、来源、最近访问顺序、草稿命名空间与离开清理。原 `main.js` 保持一个活动内容区。按修订守卫旧请求，挂起时中止读请求、计时器和试听，提交在后端独立结算。工作台汇总通过原 bootstrap 和 activity 的权限内投影取得。固定流程页面按需加载 `probes`，流程、计划及记录各自维护交互。浏览器每次进入原始报告、标注、时间轴和任务页，继续走原路由及原业务确认。

### 通话同步、归档和计时

- `ProbeChanges` 的提交修订号表示新增、实发进度、终态或录音可用性已更新。通话序号上界只用于冻结筛选范围。`records/live.js` 按当前页签的修订和所选记录请求 `GET calls/window`。无变化时只读两个索引值。变化时用同一个可重复读事务查询统计、列表和变化的详情。下载时传 `collect=1`，服务端在该事务内对同一范围生成脱敏明细。正在回听且已移出筛选的记录可单独更新详情，始终排除于该范围和文件。独立详情轮询 `calls/{id}/stamp`。失效读请求不能提交到另一个页签。
- `TrackStore` 独立记录初始摘要、长度、封存时间和等级。`ProbeTracks` 在打开一通、请求原件或主动核对时验读。确认损坏或恢复先保存核验结论，后尝试派生混音。失败不回滚已确认的损坏。临时错误保留上次结果。列表、导出与未变记录的轮询不读取 WAV。
- `evaluation/fixed/FrameCadence` 按统一单调原点排列 20 毫秒帧和挂断。前一间隔准备下一包，每个边界按同一绝对计划等待。保留唤醒、快照、就绪、派发、写前检查、UDP 写入返回和实发留证时点。`handedOffUs` 只作诊断，保护和分位数沿用旧版的较晚时点 `sentUs`。相邻写出至少间隔 18 毫秒，避免积压紧发。保护一律对照原始计划，实际写出或拆线越限仍判异常。计时适配器无收发与存储逻辑，退出媒体循环即释放。原有评测和监听不走固定帧适配器。
- `phone/FixedReceiver` 在独立平台线程上读取同一非阻塞 UDP 端口。每批最多 64 包。到达时标、可信来源、RTP 序号与缺口仍归 `FixedMedia`，发送线程只读不可变快照。结束后等待收音线程退出再封存。原始收包诊断最多保留 24,576 条，超出继续统计包数、解码和最大耗时，单列 `rxTrace.omitted`。零包、错误来源和解码失败不作无声。
- `control/DarwinFrameTimer` 在开始前用最短包围区间对齐 Java 和 Mach 单调时钟，记录区间宽度。内核定时器按绝对截止点唤醒，即使 Java 迟入也不会再等整个旧间隔。每个边界的 `timer` 记录等待次数和最后一次进入、内核返回、恢复 Java 的微秒时点，未进入为 −1。返回至恢复的差值可包含 JNI、调度和全局暂停，不能单独作为归因。保护统一由 Java 单调时钟执行。
- `TimingStop` 在首次保护时固定阶段、原计划与判定时刻。实发包计数与保护单列，挂断无音频下标。`ProbeArchive` 在封存事务保存 `ProbeTiming`。旧行只读投影由 `LegacyTiming` 结合原事件及提示生成，缺字段保留未知。列表和下载不携带逐帧数组。波形可重建与实录是否可听分别展示。
- `phone/FrameReceipts` 每 16 帧分块保存实发证据。等待前暂存本帧 PCM 并清空待写槽，成功交付后顺序复制原样点和实际 UDP 包内载荷，最后才递增已写数量并判定 `sentUs`。准备时长、两次复制完成时点单列，失败前缀不含已准备但未写出的帧。

### 单通媒体进程

[任务执行器](../backend/src/main/java/cn/voicelab/jobs/probe/ProbeWorker.java)在原实例锁内使用[媒体会话](../backend/src/main/java/cn/voicelab/jobs/probe/media/MediaSession.java)。子进程由同一 JAR 的分支入口启动，不初始化 Spring。用户提交的数据不进入命令行。每通通过一对匿名管道传入冻结路由、帧表、PCM，先校验摘要、绑定端口并请求许可，再由父进程复核时段、归属、撤销和额度并登记发送意图。只有一次许可，无重启、失败重拨或切换时钟补帧。父进程保留任务、停止、计划和归档职责，失联走原待核流程。子进程独立读停止指令，管道关闭即停止，父进程先等子进程退出再释放实例锁。

媒体只依赖子进程的单调时钟。父进程暂停可能延后进度显示、撤销传递或归档。进度与事件由辅助线程约每 90 ms 传送，写管道不占用发送线程。原始音频在拆线后传回，先比对实发帧数和摘要。每通多一次 JVM 启动及额外内存，实际发起时刻仍受原时段校验。子进程堆初始 160 MiB、上限 256 MiB，年轻代 96 MiB，启动工作在首包前完成。操作系统抢占、子进程自身暂停或设备故障仍可能触发原有保护。

`timing.receipts.writeCpuNs` 包含原写前检查到写出并留证的线程 CPU 时间，负值表示不可用。诊断值不参与保护。接收槽只有实际发送后才能确认为双声，封存时按双轨逐句复核首个重叠点。摘要 `coverage` 记录实发区间的接收槽、缺口和全部有效解码数。历史记录缺字段保留未知。需关注下的越限开关使用独立条件与原筛选取交集。
