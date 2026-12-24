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
  RUNNING --> STOPPING
  STOPPING --> CANCELLED
  RUNNING --> COMPLETED
  RUNNING --> PARTIAL
  RUNNING --> FAILED
  RUNNING --> INTERRUPTED
```

服务重启后，队列中未领取项继续。正在运行的批次一旦失去执行器，恢复时标记中断。未完成的通话不会静默重拨。复测会新建任务，需要重新预检并核对所有将执行的版本和遍数。旧记录可继续查看。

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
