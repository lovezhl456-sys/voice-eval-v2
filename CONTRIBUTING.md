# 开发与验证

- 后端使用 JDK 17、Maven 3.9、独立 MySQL 8.4 库。前端为静态 ES 模块，使用 Node.js 24 做语法和协议检查。运行时不需要 Node。
- `./deploy/verify.sh` 构建、执行单元测试、检查静态资源和发布包。浏览器脚本使用已有 Playwright 与无头 Chromium。
- 集成验收请使用新的本机数据库、隔离端口及空实例，测试会创建合成材料和任务。不要对日常数据库运行测试。先启动 JAR，设置指向本机实例的 `TEST_URL`，例如 `http://127.0.0.1:18769/voice-eval/`。
- 运行 `node tests/browser.cjs` 验证示例、关页、复听、恢复与跨批配对。运行 `node tests/contracts.mjs` 验证外发授权、幂等性、音频、提交、取消及多种协议。独立来电验证见[电话说明](docs/telephony.md)。CI 的运行环境见 完整仓库中的 `.github/workflows/ci.yml`。
- 改动模型、时钟或音频逻辑时另做相关档位验证。保留失败证据和版本边界，不为跑测试调用未批准的真实付费线路。
- 不提交部署密钥、评测音频、导出材料、构建目录或日志。发布配置只能引用环境变量，示例使用合成输入。新功能按职责放在对应模块，避免扩大控制器职责。

## V9.1 专项

在隔离实例设置 TEST_URL 后，按顺序运行原浏览器与契约测试、tests/retry.mjs、tests/acceptance.mjs、tests/experiments.mjs、tests/materials.mjs、tests/workspace.cjs、tests/microphone.cjs。统一入口 ./deploy/verify.sh 已包含这些检查，实例需要预先启动。麦克风测试只使用页面内测试输入，先插入一项占用媒体资源的任务，验证排队时未开启采集。tests/presets.mjs 仅在已经导入原始固定题的隔离实例手动执行，按 16 题档使用本机回声检查投递与留存。没有接入真实目标时不能据此给出语音模型质量结论。
