# 电话接入与拨测

V9 的 SIP 与媒体收发由 [phone 模块](../backend/src/main/java/cn/voicelab/phone/)执行，没有合并或依赖外部语音中控代码。Java 进程可以自己接听，也可作为主叫。

## 在本机复现一通

1. 「语音系统」添加本机回声或已接好的语音级联。
2. 「电话接入 → 选择录音拨测」，选一段录音，指定 SIP / RTP · PCMU 或 PCMA。选择该语音系统。
3. 预检并提交。后端在本机建立两侧 SIP 会话，交换 SDP，实际通过 UDP 发送和接收 G.711 媒体。复听报告看首声、停声、呼叫与挂断事件、RTP 收发包数和序号缺口。回声只用于验证路径。
4. 要验证独立呼入，选择「新建接听任务」，选中接听系统。任务进入执行中后，使用测试软电话直拨 `sip:9909@127.0.0.1:15096`。也可运行 `node tests/phone.mjs`，它是独立的回环 SIP 客户端，使用生成的提示音。

## 部署参数

| 参数 | 默认值 | 用途 |
| --- | --- | --- |
| VOICE_SIP_BIND | 127.0.0.1 | 信令和媒体本机绑定地址 |
| VOICE_SIP_ADVERTISE | 127.0.0.1 | 对端能到达的本机 IPv4 |
| VOICE_SIP_PEER | 127.0.0.1 | 允许的信令和媒体对端 IP |
| VOICE_SIP_EXTENSION | 9909 | 来电分机 |
| VOICE_SIP_PORT | 15096 | SIP / UDP 监听端口 |
| VOICE_RTP_START | 46500 | 偶数起始端口，接听侧使用首个端口，主叫使用加 2 的端口 |
| VOICE_SIP_DIAL | 空 | 只允许一个预设测试分机，格式为 数字分机@固定IPv4:端口，IP 必须等于已授权对端 |

在受控内网接入 PBX 时，将测试路由指向工作台地址和分机。媒体需由同一个已登记 IPv4 对端锚定。部署者负责出口限制、授权与电话费用。浏览器不能输入任意被叫。容器默认没有映射 SIP 和 RTP，电话跨宿主机部署应使用原生模式并明确配置受信网络。

## 能力边界

支持 IPv4、UDP、单路双向音频、静态载荷 0/8、20 ms、固定对端。实现 INVITE、SDP 协商、ACK、BYE、OPTIONS 和有限的取消处理。会话按需监听，接听等待最长 60 秒，通话最长 180 秒。未提供生产交换机、SIP 注册鉴权、复杂 NAT 穿透、SRTP、DTMF、多线路路由或完整 SIP 事务栈。超时和序号缺口需结合原声排查。本机回环无法证明运营商或真实外线的质量。

协议参考 [SIP](https://www.rfc-editor.org/rfc/rfc3261.html)、[SDP Offer/Answer](https://www.rfc-editor.org/rfc/rfc3264.html)、[RTP](https://www.rfc-editor.org/rfc/rfc3550.html) 和 [G.711 载荷](https://www.rfc-editor.org/rfc/rfc3551.html)。
