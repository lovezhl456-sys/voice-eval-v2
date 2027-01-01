# V9 的安装、升级与回退

推荐一个使用者独立部署一个实例。用户通过浏览器操作。基础部署只需 Java 与 MySQL。需要离线语音预标时，可让启动脚本同时管理一个独立的本机计算进程。

## 原生部署

准备 MySQL 8.4 和 Java 21。源码构建需要 JDK 21 和 Maven 3.9。多版本环境中，将 `JAVA_HOME` 指向 JDK 21，并用 `mvn -version` 核对实际使用的版本。升级时先切换运行环境，再启动新包。先创建专用空库。以下语句假设 MySQL 与应用在同一台机器，数据库连接走 IPv4 回环。管理员需替换口令占位符并为数据库命名，不能直接用于已有业务库。

```sql
CREATE DATABASE voice9 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs;
CREATE USER 'voiceapp'@'127.0.0.1' IDENTIFIED BY '<填写新的随机口令>';
GRANT ALL PRIVILEGES ON voice9.* TO 'voiceapp'@'127.0.0.1';
```

用部署环境的秘密管理功能注入 `VOICE_DB_PASSWORD`。应用启动时通过 Flyway 创建或升级表结构。首次启动前先保证该账号具备对专用库执行迁移的权限。不要用数据库管理员账号运行应用。

```sh
mvn -f backend/pom.xml clean verify
./deploy/start.sh
```

打开 [工作台](http://127.0.0.1:8769/voice-eval/)。[服务状态](http://127.0.0.1:8769/voice-eval/api/health)校验数据库连通性。网页、接口、录音均使用同一端口。部署包直接从 JAR 提供 `frontend/` 的原生模块和 CSS。

| 配置 | 默认值或说明 |
| --- | --- |
| `VOICE_BIND`、`VOICE_PORT` | 127.0.0.1、8769 |
| `VOICE_CONTEXT` | /voice-eval，保留前导斜杠，末尾不带斜杠 |
| `VOICE_DB_HOST`、`VOICE_DB_PORT` | 127.0.0.1、3306 |
| `VOICE_DB_USER`、`VOICE_DB_NAME` | voiceapp、voice9 |
| `VOICE_DB_SSL` | 默认 PREFERRED。跨主机需由管理员配置经过验证的证书并使用 VERIFY_IDENTITY |
| `VOICE_ADMIN_TOKEN` | 设置后管理操作需要显式授权。未设时仅回环直连管理 |
| `VOICE_PUBLIC_ORIGIN` | 反向代理公开来源，如 `https://voice.example.org`。不带子路径 |
| `VOICE_TRUSTED_ORIGINS` | 逗号分隔的外部 HTTPS 原点，默认空 |
| `VOICE_BENCHMARKS` | 默认 false，核验完基准样本后设为 true |
| `VOICE_WORKER` | 默认 true。只进行一次性导入时关闭 |
| `VOICE_RUN_DIR` | 启动脚本保存按摘要命名的不可变运行副本的目录 |

负载限制和权限取决于所选语音系统。录音存在应用数据库，建议预留备份和增长空间。只发布数据库之外的应用端口，使用独立受信网络。多个工作台实例不要共用 SIP 和 RTP 端口。

## 反向代理与端口

默认独立使用。若挂在反向代理下，让代理和应用的路径一致，将客户端的原始 Host 通过 `X-Forwarded-Host` 由代理覆盖传入。配置 `VOICE_PUBLIC_ORIGIN` 和管理令牌，入口限定本机或受控内网。页面不从端口推断导航和管理地址。不要用未受保护的代理公开音频。

## 回归与趋势开关

| 配置 | 默认值 | 用途 |
| --- | --- | --- |
| `VOICE_REGRESSION` | `true` | 允许计划执行和排期。设置为 `false` 时保留查询，阻止新触发及回归任务领取下一通 |
| `VOICE_REGRESSION_GRANTS` | `false` | 仅在部署者允许后，管理员才可为特定修订签发定时外发额度。SIP 外拨始终逐批确认 |
| `VOICE_TRENDS` | `true` | 关闭后隐藏趋势入口并拒绝趋势请求，保留原比较与快照 |

V6 只增加回归相关表。升级前确认目标数据库的默认排序规则与原表一致，尤其是恢复到另一座 MySQL 实例时。可先执行以下只读核对，新表的外键需引用 `vl_job.id`。

```sql
SELECT s.default_collation_name, c.collation_name
FROM information_schema.schemata s
JOIN information_schema.columns c ON s.schema_name=c.table_schema
WHERE s.schema_name=DATABASE() AND c.table_name='vl_job' AND c.column_name='id';
```

若两列不同，先在隔离库按原表的排序规则恢复和检查迁移。不要在正式库试改历史迁移文件。关闭开关无需删除计划、任务和结果。回退程序前还需处理待确认、暂停及已排队的回归任务，防止旧版执行器跳过新的逐通授权检查。

## 本机预标

默认不启用语音模型，手工、基础分段、人工复核和转用例可直接使用。可选处理器适用于已有 MLX 环境的 Apple 芯片 Mac，仓库和 JAR 不含权重、环境或音频。常规容器也不自带此环境。

1. 准备本机 Python 3.11 或更高版本，已有可用的 NumPy、PyTorch、silero-vad、onnxruntime、transformers、mlx、mlx-audio。SenseVoice 定位还需 sherpa-onnx。准备已获授权的离线模型，不在服务启动时下载。
2. 在版本库以外准备本账户所有、无组或其他用户写权限的 JSON 配置，建议权限 `600`。填写真实绝对路径。`asr` 为 MLX Qwen3-ASR 目录，`endpoint` 为 Smart Turn v3.2 CPU ONNX 文件。可省略 `sense` 和 `indonesian`，分别对应有 model.int8.onnx 与 tokens.txt 的 SenseVoice 目录、带 config.json、vocab.json 和 pytorch_model.bin 的印尼语 Wav2Vec2 CTC 目录。只选用可信权重。
3. 运行前设置 `VOICE_LABEL_PYTHON` 为环境中 Python 可执行文件的绝对路径，`VOICE_LABEL_CONFIG` 为上述配置路径。默认处理器入口为 `label-worker/server.py`。使用分版本应用副本时，将 server.py、predict.py、alignment.py、recognition.py、spoken.py 一同复制到同一私有目录，并将 `VOICE_LABEL_SERVER` 指向对应的 server.py。用 `./deploy/start.sh` 启动。
4. 启动器创建专属的本机套接字目录，计算进程不继承数据库凭据。进入语料标注查看连接状态。连接状态只说明本机套接字已就绪，首次预标才加载权重。用一段有权使用的录音验证分段、转写和试听位置。模型出错时检查服务日志，已保存的片段保留。CPU、内存和首次加载时间会影响排队。
5. 停止服务后处理器随主进程关闭。取消 `VOICE_LABEL_CONFIG` 后重新启动即回到基础部署。请勿对外转发套接字。预标只在本机计算，后续将用例送至外部系统仍需评测授权。

V9.6 的 Flyway V7 新增三张表。升级前保存现有数据库、配置及可运行包，先在隔离实例核对原标注载入和旧业务数据。回退时使用配套的库版本，先保存切换后新增的任务及审核内容。

### V9.9 部署与检查

处理器源码（`server.py`、`predict.py`、`alignment.py`、`recognition.py`、`spoken.py`）和应用包使用同一提交。主服务启动后到「语音系统 → 本机识别器」检查可登记版本。此步骤核对处理器、配置和依赖，不执行转写。只有在获准的隔离实例实际回放识别题，才能验证推理可用。模型或处理版本变化时，按提示重新登记，禁止把旧报告改成新版本名。未安装可选依赖时保留已有版本和历史结果。

V9.9 沿用 Flyway V9。升级时先确认预标、通话、回归和复判队列空闲，保留旧包、配置、处理器及数据库恢复点。切换应用和处理器后，通过已有入口确认健康版本、历史报告和几条原标注的版本。重新打开浏览器页面。回退前保留新版本期间的记录，尤其是新增等待范围和接话判据。旧版无法执行这些新判据。

本机处理器使用 Unix 域套接字和 Python 的 `socket.send_fds`、`socket.recv_fds` 在专属进程间传递连接。按同一次提交、相同语种和未变化的模型文件复用推理器。处理进程至多接受 48 次连接，闲置约 3 秒后回收。主服务仍按录音逐份登记、逐段保存。遇到关闭连接、推理错误或进程退出时检查当前任务状态，再从已保存位置继续。权重、分段方式或预标处理版本变化时重新预标，旧建议保留供回查。

可选的 SenseVoice 用同一次定位结果提供字词对照。未配置或无法取得证据时，不显示两路一致。中文短句补检要求同时有可用的字词锚点。既有开启条件与本机引擎的版本绑定，变更处理器后，应重新检查质检证据与适用范围。

## V9.15 实播与版本核对

本次 Flyway V17 和 V18 仅新增分析队列、逐轮意见、核对要点和复核费用回执表。升级不投递历史用例。确认已有任务空闲或暂停，保留专库、配置和应用包的一致备份。先对副本试迁移，再切换应用。回退使用相匹配的库和程序，保护升级后新增的数据。

本机逐词定位需要 SenseVoice 和 `spoken.py`。额度核对由已批准的本机模型网关提供。`eval.judge.gpt` 必须绑定 `gpt-6.3-astra`、OpenAI 聊天接口与可用的目录修订，复核使用低推理档与结构化回答。用户确认前不得发送真实材料。原系统路由、识别器和电话模型独立管理。重启后从评测分析检查读取、队列、复核预览和模型版本。复核预览只检查数据、版本和费用，不提交推理。

## 回答复核

V9.10 追加 Flyway V10 和 V11，创建回答核对任务、分声道转写与人工意见三张表，增加对照转写依据。旧业务表不回填，升级不自动扫描或重跑历史数据。升级前另查 `vl_answer_task` 中的排队或运行项（首次从旧版升级时还没有该表）。回退需使用相匹配的数据库与版本。

管理员可用双轨录音复听。先按上文配置 `VOICE_LABEL_PYTHON` 和 `VOICE_LABEL_CONFIG`，至少提供一种整段转写器。内容初筛需要 Python 3.11 以上和本机模型网关。未配置时仍可转写和人工复核。

- `VOICE_ANSWER_CONFIG` 使用受信任账户拥有、非符号链接、无组写或其他用户写权限的 JSON 文件。内容为 `{"workflow":"eval.judge.gpt","provider":"openai","model":"gpt-6.3-astra"}`，不保存凭据。
- 处理器从 `127.0.0.1:8790/v1/models` 核对工作流、外部标记、上游服务、型号和目录版本。只有用户确认后才把本次双方转写交给 GPT。网关检查版本、按请求先预留额度，禁止在请求失败时改走其他模型。旧配置需要显式迁移。
- `VOICE_ANSWER_SERVER` 默认为 [answer-worker/server.py](../answer-worker/server.py)，保持同一版本的 `engine.py`、`verdict.py`、`semantic.py` 和 `label_draft.py` 在旁。使用 `deploy/start.sh` 创建私有套接字目录。两份处理器各自随主进程退出，推理按需启动。避免让进程继承云端凭据。容器部署需自行提供受支持的模型运行环境，默认不包含处理器权重。
- 可选 `VOICE_ANSWER_EXAMPLES` 指向可信本机的独立实录目录，`VOICE_ANSWER_EXAMPLES_HASH` 为 `index.json` 的小写 SHA-256。清单格式为 `answer-review-1`，包含 `job.rows`、`scans`、`tasks` 以及可选的 `studies`。三轨文件名为内容摘要加 `.wav`，只允许读取清单列出的音轨。清单和单文件各不超过 8 MiB。实录含录音和对话内容，请放在 Web 静态目录以外，不随源码分发。
- 实录分组可以带 `proof`，只用于已有完整证据的单次采集对照。保存前核对 `groups` 的两版分母和原报告、`details` 的 B 版通话编号、候选时间和确认位置。此视图适用于每题一次、A 版原生与 B 版 ATD、仅时序判断、AI 辅助确认的实例。其他实验应省略该字段，按本机任务查看原报告。

用管理员在相同来源打开 `api/answers/available`，核对 `speech`、`judge`、`examples`。入口可用只说明配置和连接存在。另在隔离实例核对一通获准的原声，验证实际模型版本、复听和重开。模型文件或处理版本变化时重新预览，不要覆盖历史依据。

## 标注质检

V9.8 新增 Flyway V8（策略、抽样批次、抽样项、人工意见、内部采纳、操作记录）与 V9（按需复判）。部署时使用同一版本的 JAR 和可选的离线处理器。浏览器独立复核页和所有模块均打包在 JAR 中。沿用同一实例的管理授权和来源检查，席位入口不授予额外的数据权限。请勿在日志或外部分享中记录席位链接。

升级不会补跑历史录音或建立生效策略。使用入口、试算和回退条件见[标注质检](label-quality.md)。停止服务前还要核对是否有排队中的预标或复判，尽量等已领取的任务完成。退回较早结构需先保护本轮产生的意见和标注。

## 升级与回退

V9.12 按顺序追加迁移。V12 保存本批提交时的留出组快照，V13 从历史固定回放提取已用音轨和已登记同源代号，V14 为人工意见增加选填核对信息，V15 为原轨和代号增加双向索引。V13 会读取历史回放，V15 会为已有标注版本建立索引，升级时预留处理时间。迁移不重新投递录音，不补写旧批次的首测结论。旧版转写与复听意见保持可读。

升级前核对目标库的 Flyway 历史、备份和当前库默认排序规则。新库、V14 及更早版本、已执行 `V15__speaker_history.sql` 的库使用默认路径。V16 新建问题事件与写入保护表，库默认排序规则须与 `vl_run.id` 相同。

只有已执行 `V15__issue_history.sql` 的独立预览库需要另一种顺序。先在副本验证，保留原来的 V15，再通过 V16 增加说话人索引。用对应发布版本的源码在仓库外新建专用目录，以下变量仅传给这一个实例，每次启动都要设置。后续版本升级时用相应版本的脚本重新生成新目录。不要改写已应用的 SQL、清除迁移历史或在多个站点之间共用数据库。

```sh
./deploy/issue-first.sh /absolute/path/to/new-directory
export SPRING_FLYWAY_LOCATIONS=filesystem:/absolute/path/to/new-directory
```

- 先停止提交，等待当前任务完成或在界面停止。记录服务版本、配置及库名，完成可恢复的数据库备份。新旧版本的数据库独立保存。
- 用新包启动并检查迁移、录音读回及一轮示例。禁止在服务运行时直接覆盖它正在使用的 JAR。启动脚本会以摘要命名运行副本。
- 停止时使用进程管理器的正常停止流程或前台 Ctrl+C。中断任务保留已完成的通话，重启不会自动重拨未完成通话。尚未执行的排队任务会继续。
- 需要回退时，停止新服务，使用与先前数据库版本匹配的发布包。代码回退不能回滚 MySQL 结构。旧站点可以继续使用原 V8 数据，V9 后续写入不会反向同步给 V8。

安装机制可对照 [Spring Boot SQL 数据访问](https://docs.spring.io/spring-boot/3.5/reference/data/sql.html)、[数据库初始化](https://docs.spring.io/spring-boot/3.5/how-to/data-initialization.html)及 [Docker Compose 就绪顺序](https://docs.docker.com/compose/how-tos/startup-order/)。

## V9.24 多页签与固定拨测

Flyway [V23](../backend/src/main/resources/db/migration/V23__fixed_probes.sql) 追加 16 张 `vl_probe_*` 表。旧电话目的、旧回归许可与历史用例不自动转入。迁移前保留已验证的配套冷备、程序、启动配置和处理器。先在隔离库验证旧库升级与整套回退，再部署。新单通、周期和目标许可的初始配置均为关闭或空，操作与环境项见[固定流程拨测](fixed-probes.md#部署与线路)。

回退前停止新增请求，暂停计划，确认在途和待核结果、媒体所有权、未完成的归档及新增数据。保护升级期的完整数据和原始轨。另用旧备份和匹配旧包验证原有记录、许可及队列，再切换配套程序和数据库。旧版不可直接指向已升版的库。重新开放时使用匹配版本读取新时期数据，核对待核意图，禁止集中追补。关闭拨测能力无需删表。

### V9.24.1 升级

[迁移 V24](../backend/src/main/resources/db/migration/V24__probe_history.sql)增加通话变更修订、封存索引及计划额度复算标记。只从 V23 的原轨元数据填充索引。不会补录旧内容，原有空库保持空白。升级后共 18 张固定拨测表。配套回退使用原包和 V23 备份，保全升级后新增的数据。

macOS 上运行 `./deploy/verify.sh` 时，已有的 Xcode 命令行工具和 JDK 21 头文件用于编译当前架构的[线程定时器](../backend/src/main/native/darwin/frame_timer.c)。动态库及其 SHA-256 随 JAR 打包，首次固定拨测前核对并加载，临时副本随后删除。定时器只在当前专用媒体线程申请 20 毫秒周期的时限调度，退出前释放，无需改动系统配置。系统可拒绝或降级请求，不能保证硬实时。没有编译器、不匹配、装载失败及其他系统沿用 Java 等待。可通过 JVM 参数 `-Dvoice.probe.javaClock=true` 选择 Java 路径，纯 `mvn clean verify` 也生成通用包。验收应同时核对实际包摘要和逐通的 `timing.clock`。不同等待方式须分别测量。

### V9.24.2 升级

[迁移 V25](../backend/src/main/resources/db/migration/V25__probe_timing.sql) 仅为通话表增加可空的 `timing_summary`。表数仍为 18。旧报告与事件保留原值，不回填。先用 V24 合成库验证新旧记录，回退到独立 V24 副本时须搭配相同的旧包，再用新包打开升级库核对增量。正式切换前按上节保全库、运行包、配置和处理器。

macOS 时钟使用绝对定时器，未加载本机库时固定发送线程使用 `JAVA_KQUEUE` 分段等待，单次至多请求 6 毫秒选择器超时，按同一绝对点重算，不足 4.5 毫秒时主动等待。仅在 Java 退路的固定帧平台线程申请较高的 Java 调度优先级，关闭时复原。操作系统是否优先运行该线程仍由主机决定。主动等待会占用 CPU，不能保证线程实时获调度。其他系统的 `JAVA_PARK` 需另行实测。无论路径如何，原保护和间隔均适用。使用[逐帧核对](fixed-probes.md#逐帧核对与波形恢复)查看本通的实际策略。不要依据另一种时钟或另一台机器的结果放行。
