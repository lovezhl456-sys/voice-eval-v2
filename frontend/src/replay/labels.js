// 协议事件与媒体动作使用同一组标签，帧、位置和代次明确区分。
export const actions={START:'回答开始',AUDIO:'音频包',DONE:'回答结束',CANCEL:'取消',REPLACE:'替换',CLEAR:'清空缓冲',
 TURN:'新话轮',BAD_AUDIO:'损坏音频',DISCONNECT:'断流',NO_CLOSE:'关闭未确认',HANDSHAKE_FAIL:'握手失败'}
export const steps={...actions,TAKE:'取帧',WRITE:'写入录音',SEAL:'封存',UNMATCHED:'清单不符',BEFORE_TAKE:'取帧前',FINAL:'最终汇总'}
export const phase={BEFORE:'取帧前',IN_FLIGHT:'取后写前',AFTER:'写轨后'}
export const effects={SPLIT:'分包',MERGE:'合包',TRIM:'截短尾包',SILENCE:'替换为静音',EMPTY:'空包',
 DELAY:'延迟',LATE:'迟到',JITTER:'随机抖动',BURST:'集中到达',PAUSE:'停顿',DROP:'丢失',DUPLICATE:'重复',
 SWAP:'交换顺序',ANONYMOUS:'去掉回答编号',INTERRUPT:'打断',CANCEL:'主动取消',REPLACE:'替换回答',
 CLEAR:'清空缓冲',MIX:'多代混合',DISCONNECT:'断流',MALFORMED:'损坏音频',NO_CLOSE:'关闭未确认',HANDSHAKE_FAIL:'握手失败'}
export const verdicts={PASSED:'通过',EXPECTED:'符合故障预期',NEW_FAILURE:'新增失败',PERSISTENT:'持续失败',RECOVERED:'已恢复',
 UNCHANGED:'保持通过',INCOMPARABLE:'不可比',MISSING:'缺证',FAILED:'执行失败',INTERRUPTED:'已中断',NOT_TESTED:'未测',
 SKIPPED:'跳过',RUNNING:'执行中',WAITING:'等待',CANCELLED:'已取消'}
export const protocols={STREAM:'STREAM',FISH:'FISH',QUEUE:'仅队列'}
export const scopes={PROTOCOL:'可按协议重放',QUEUE:'仅可复算队列',LISTEN:'仅可复听',NONE:'证据不足'}
export const counts={enqueued:'累计入队',written:'实际写轨',cleared:'已清除',inFlight:'在途',pending:'待播',padding:'补零'}
export const metrics={...counts,peak:'排队峰值',firstMs:'首声（ms）',endMs:'采集截止（ms）',lagMs:'送帧滞后（ms）'}
export const failures={HANDSHAKE:'握手失败',DISCONNECT:'中途断流',NO_CLOSE:'关闭未确认',MALFORMED:'音频损坏',CAPACITY:'记录溢出',PROTOCOL:'协议错误'}
export const modes={VIRTUAL:'虚拟时钟',LOOP:'本机回环 · 20 ms'}
export const relations={RULES:'规则改变',VARIANT:'输入变体',REPEAT:'同版复跑',BUILD:'程序版本对比',CLOCK:'实时时钟对照'}
export const positive=['PASSED','UNCHANGED','RECOVERED','EXPECTED']
export const failed=['NEW_FAILURE','PERSISTENT','FAILED','MISSING','INCOMPARABLE']
export const unfinished=['CANCELLED','INTERRUPTED','NOT_TESTED']
