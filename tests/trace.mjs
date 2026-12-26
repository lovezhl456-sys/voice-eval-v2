import assert from 'node:assert/strict'
import {extract,phaseStats,lanePoints,diagnosis,isVoice,eventAt,omissionNotice} from '../frontend/src/analysis/trace/events.js'

const point=(event,generation,ms,status='observed',stage='response')=>({event,generation,stage,ms,status})
const legacy={verdict:'SILENT',events:[
 {type:'realtime.setup',text:'会话设置到就绪 420 ms，尚未送入客户声音',ms:0},
 {type:'realtime.gate.wait',ms:5660},{type:'play.clear',ms:8100},{type:'realtime.detected',ms:9140},
 {type:'metric.asr',text:'48',ms:1500},{type:'metric.asr',text:'50 ms',ms:3000}
]}
const events=extract(legacy)
assert.equal(phaseStats(legacy).setup[0].value,420)
assert.equal(phaseStats(legacy).asr.length,1)
assert.equal(diagnosis(legacy,events).label,'撤回后未见起声')
assert.ok(lanePoints(events,8500).every(x=>x.ms<=8500&&x.stage!=='setup'))
assert.equal(phaseStats(legacy).playback.length,0)
const points=[
 point('first_chunk',1,10),point('cancel',1,30,'cancelled'),point('first_voice',1,60,'late','playback'),
 point('first_chunk',2,90),point('first_voice',2,290,'observed','playback'),
 point('first_voice',null,500,'observed','playback'),
 {...point('end',2,280,'observed','llm'),durationUs:4300},
 {...point('end',1,300,'late','llm'),durationUs:4800}
].map((p,i)=>({...p,seq:i+1}))
const raw=phaseStats({trace:{points}})
assert.deepEqual(raw.playback.map(s=>s.value),[200])
assert.deepEqual(raw.llm.map(s=>s.value),[4.3])
assert.equal(extract(null).length,0)
assert.equal(phaseStats({events:[{type:'realtime.chunk',ms:99}]}).playback.length,0)

// 被撤回后才上报的有声点不能遮蔽独立的旧录音证据，或在无声时误报起声。
const silent={verdict:'SILENT',trace:{points:points.slice(0,3)}}
assert.equal(diagnosis(silent,extract(silent)).label,'撤回后未见起声')
const legacyVoice=extract({...silent,events:[{type:'output.first',ms:60}]}).find(isVoice)
assert.equal(legacyVoice.code,'output.first')
assert.ok(!legacyVoice.supplement)
for(const status of ['late','cancelled','failed','truncated','reported','upper']){
 const samples=[point('first_chunk',1,5),point('first_voice',1,10,status,'playback')]
 assert.equal(phaseStats({trace:{points:samples}}).playback.length,0)
 assert.ok(!extract({trace:{points:samples}}).some(isVoice))
}
const sameFrame=[point('first_chunk',3,20),point('first_voice',3,20),point('cancel',3,20,'cancelled')]
assert.deepEqual(phaseStats({trace:{points:sameFrame}}).playback.map(p=>p.value),[0])
const withdrawn=[sameFrame[0],sameFrame[2],sameFrame[1]]
assert.equal(phaseStats({trace:{points:withdrawn}}).playback.length,0)
assert.equal(extract({trace:{points:withdrawn}}).find(isVoice),undefined)
const invalid=[
 point('first_chunk',4,10),{...point('first_voice',4,50),clock:'gateway'},
 point('first_chunk',5,30),point('first_voice',5,20),
 {...point('first_chunk',6,0),turn:1},{...point('first_voice',6,0),turn:2},
 {...point('end',1,10,'observed','llm'),durationUs:-10}
]
assert.equal(phaseStats({trace:{points:invalid}}).playback.length,0)
assert.equal(phaseStats({trace:{points:invalid}}).llm.length,0)
assert.match(omissionNotice({events:[{type:'realtime.omitted'}]}),/折叠/)
assert.match(omissionNotice({trace:{dropped:2,legacyDropped:3}}),/5 条/)
assert.equal(omissionNotice({}),'')
assert.equal(eventAt([],0),undefined)
const timed=[{ms:10,id:1},{ms:10,id:2},{ms:40,id:3}]
assert.equal(eventAt(timed,9),undefined)
assert.equal(eventAt(timed,10).id,2)
assert.equal(eventAt(timed,39).id,2)
assert.equal(eventAt(timed,100).id,3)

// 通过数组访问次数约束复杂度，避免按运行时长断言导致机器间结果不稳定。
const batch=Array.from({length:512},(_,i)=>[point('first_chunk',i+1,i*200),point('first_voice',i+1,i*200+80)]).flat()
let reads=0
const counted=new Proxy(batch,{get(target,key){
 if(typeof key==='string'&&/^\d+$/.test(key))reads++
 return target[key]
}})
assert.equal(eventAt(counted,81).ms,80)
assert.ok(reads<16)
reads=0
assert.equal(phaseStats({trace:{points:counted}}).playback.length,512)
assert.ok(reads<=3*batch.length)
console.log('通过旧记录、准备分离、撤回、迟到、代次、时钟、截断、二分跟随和线性阶段统计。')
