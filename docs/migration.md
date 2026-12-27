# V8 只读迁移到 V9

全新部署可以跳过。旧版在独立库运行，迁移不会删除旧数据或切换旧站。先暂停旧版写入，确认目标是专用 MySQL 库。建议保留可恢复的旧库与配套 WAV。

## 一次性导出

导出时使用原仓库 `voice-eval-workbench` 的 V9 快照 `2b0f3d5` 中的 `legacy/v8/tools/export_v9.py` 和原有 Python 3.12 环境。将 `V9_SOURCE` 指向该快照的工作树根目录。独立仓库只负责导入，正常运行无需 Python。已有导出清单时可跳过导出。

```sh
export V9_SOURCE="/path/to/original-v9-worktree"
export V8_DATA="/path/to/v8/data/voice"
export VOICE_V8_ARCHIVE="/private/path/v8-export.ndjson"
export VOICE_V8_MEDIA="$V8_DATA/media"
export V8_PYTHON="/path/to/v8/.venv/bin/python"
(cd "$V9_SOURCE/legacy/v8" && "$V8_PYTHON" -B -m tools.export_v9 "$V8_DATA" "$VOICE_V8_ARCHIVE")
```

导出目的文件必须不存在，父目录需为私有目录。只迁题库可在末尾加 `--samples-only`。导出不操作模型，SQLite 以只读方式打开，基准报告和已保存版本对比使用原有算法。录音按内容摘要核对，清单只保存音频引用，导入完成前不要删除原录音。导出文件包含文本和评测结果，不能进 Git。

## 导入专用库

先按[部署说明](deployment.md)配置 V9 数据库与口令。导入时不开放网页和队列。按原 WAV 字节入库，后续复听不再依赖旧数据目录。

```sh
VOICE_WORKER=false ./deploy/start.sh --spring.main.web-application-type=none
unset VOICE_V8_ARCHIVE VOICE_V8_MEDIA
VOICE_BENCHMARKS=true ./deploy/start.sh
```

导入已核对的音频后，题目和报告索引在事务中提交。相同清单再次导入会跳过，不会创建重复记录。导入失败可在修复源文件后重试。旧报告按路径只保留首次导入的快照，后续有修订时须使用新的独立库核对。业务数据库保留全部引用的声音，磁盘预算还要包含数据库页和日志。

## 验收

- 只有预置清单、录音摘要、模式和题号都匹配的档位才出现。保留 8、16、120 题原编号和顺序。自建回归集也可直接从快捷区选择。
- V9.16 撤下旧报告索引，`#archive` 返回总览。核对既有引用时可按原路径直接打开 `#benchmark/批次号`、`#changes/前批次/后批次`、`#systems/报告号`、`#detail/通话号`、`#audio/录音评审号`、`#session/对练号` 和 `#regression/report/验收号` 等。切换外层站点时保留原来的井号及后续内容。原 V8 访问地址不会被改写。
- 核对原计划、共同有效话轮分母、首声和内容结果，检查客户及助手分轨播放。未登记的任意临时对比组合、旧版编辑状态和部分深层筛选参数不会自动重建。保留原始报告字段供核对。
- 迁移范围包含用例、通话、批次、分项报告、已登记的多路报告和版本对比、对练记录、录音评审与验收快照。私人模型连接、密钥、独立标注库、外部原始基准目录、未引用文件和专项实验库仍留在旧环境。

## 可选扩展导入

V3 至 V5 只新增表、字段和索引。部署时先在隔离库检查备份和升级。旧站无需常驻。V9 的空库、上传与实验不依赖任何外部语料。管理员可在一次性离线启动中选择以下目录，正常启动前移除这些变量。

- `VOICE_CATALOG_DIR` 中的 entries.ndjson 每行一个原题。提供 id、suite、family、language、title、preview、source、kind、pair、revision、mode、clips、rule、instruction、wire、afterMs。clips 中每项的 hash 为相对目录 wav 下同名 .wav 文件的 SHA-256，ms 和 end 分别表示原时长与准备使用的终点毫秒。音频为单声道 PCM16，16 kHz。文字题的 clips 为空。rule 保存来源、原始判分和配对元数据。保持原编号，原题更换材料时使用新的来源编号和版本。相同编号不会自动覆盖。
- `VOICE_LABEL_DIR` 中的 labels.ndjson 和 sets.ndjson 各自每行一份记录，可为空。标签含 id、title、batch、source、lang、split、allowed、rights、track、other、durationMs、items。音轨沿用 wav 目录与摘要约定。每段含 startMs、endMs、text、intent、tail、words、status、notes。自建集含 id、name 和 items，按每项 fingerprint 查找已导入的样本，追溯时保留 engine、slot、round。可选 panels.ndjson 保存旧盲评组 id、title 和 items，组内每条保留 call、stratum 与 votes 数量，不恢复新投票。
- 这两类清单由材料持有人离线整理，只有管理员可以指定目录。导入前检查素材权属、可用范围、文件摘要及磁盘空间。避免把真实素材或标注加入仓库。有关接口分别见 [CatalogLoader](../backend/src/main/java/cn/voicelab/migration/CatalogLoader.java) 和 [LegacyLabels](../backend/src/main/java/cn/voicelab/migration/LegacyLabels.java)。

```sh
VOICE_WORKER=false ./deploy/start.sh --spring.main.web-application-type=none
unset VOICE_CATALOG_DIR VOICE_LABEL_DIR
VOICE_BENCHMARKS=true ./deploy/start.sh
```

## 中文五套与增量历史

打开「公开基准 → 中文五套」或当前站点的 `#bench/cn5`。五个来源保留独立版本及题号。筛选默认使用文字初筛通过的候选，切到「全部原题」可查看待复核项。内容与时间标注留在本机。点击「中文五套 · 8 题」会把用例带到新建评测，仍须选择系统并确认。此档位独立于原来的日常 8 题。

- 增量历史先按通话与批次的原始编号核对差集。通话、批次、分项报告分别使用原路径，录音按原键及文件摘要复核。保留原判分、听评意见、版本和顺序。对同编号的新内容先查明差异，导入器不会覆盖旧记录。只有已核定顺序及输入指纹的中文八题才展示快捷入口。
- 原题目录使用上述导入格式。五套编号为 `easyturn`、`humdial`、`fdbzh`、`vcb`、`speechfc`。每条的 `cn` 保留原题号 number、初筛标记 review、复核原因 reason、来源类型 recording、固定组标记 sample 和原始标注 reference。原始 WAV 与 16 kHz 播放副本分别校验。先导入准备好的用例，再导入目录，按 `rule.id` 建立原题关联。目录在服务启动时加载，切换后重开网页核对。
- Easy Turn、HumDial 和中文双工用 `rule.audio_window` 保存整段时长、续听时长、句末、提示区间与停顿，单位为秒。按实际音轨每 20 ms 计量。无实播重叠不能判断让话，旧回复停顿后的续播不能作为追问的新回答。无法区分回答的时段需复听。旧报告保留原口径，不能与新任务混作正式验收。
- VCB 多轮只送用户声段。SpeechFCEval 的口头工具选择核对回答文本，缺文字时单列未判分，不发起业务调用。基准可保留超过普通上传时限的原声，被测系统仍有各自的单轮时限。

在准备了原始版本材料的隔离实例上，设好 `TEST_URL`，运行 `node tests/chinese.mjs` 检查中文八题、目录分组、长音、关联、逐段投递和音轨回读。它会在隔离库创建回声目标和测试任务，不应指向正式库。常规单测与模块边界检查由 `./deploy/verify.sh` 执行。
