# V9 的安装、升级与回退

推荐一个使用者独立部署一个实例。用户只通过浏览器操作，服务进程不会启动 Codex、Python 后端、原中控、系统代理或语音模型。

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

## 升级与回退

- 先停止提交，等待当前任务完成或在界面停止。记录服务版本、配置及库名，完成可恢复的数据库备份。新旧版本的数据库独立保存。
- 用新包启动并检查迁移、录音读回及一轮示例。禁止在服务运行时直接覆盖它正在使用的 JAR。启动脚本会以摘要命名运行副本。
- 停止时使用进程管理器的正常停止流程或前台 Ctrl+C。中断任务保留已完成的通话，重启不会自动重拨未完成通话。尚未执行的排队任务会继续。
- 需要回退时，停止新服务，使用与先前数据库版本匹配的发布包。代码回退不能回滚 MySQL 结构。旧站点可以继续使用原 V8 数据，V9 后续写入不会反向同步给 V8。

安装机制可对照 [Spring Boot SQL 数据访问](https://docs.spring.io/spring-boot/3.5/reference/data/sql.html)、[数据库初始化](https://docs.spring.io/spring-boot/3.5/how-to/data-initialization.html)及 [Docker Compose 就绪顺序](https://docs.docker.com/compose/how-tos/startup-order/)。
