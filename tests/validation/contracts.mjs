// 仅在隔离实例写入合成录音、回声任务与试验快照，不使用已有录音、线路或模型。
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {url,seed,get,post,sample,register,complete,waitFor} from '../support/instance.mjs'
import tone from '../support/tone.cjs'
import {scenes} from '../../frontend/src/lab/scenarios.js'

const response=path=>fetch(url+'api/'+path).then(r=>r.status)
const checks=await post('phone/check',{})
assert.equal(checks.cases.length,8)
const leg=key=>checks.cases.find(item=>item.key===key).phone[0]
assert.equal(leg('CLEAN').media.firstVoiceMs,200)
assert.equal(leg('SILENT').media.firstVoiceMs,null)
assert.ok(leg('BAD_FIRST').media.firstDecodedMs>leg('BAD_FIRST').media.firstPacketMs)
assert.equal(leg('ORDER').packets.wraps,1)
assert.ok(leg('AFTER_BYE').packets.afterBye>0)
assert.equal(await response('phone/check/calls?page=-1'),400)

const {scenarios}=await get('fulfillment')
const presets=scenarios.flatMap(s=>s.presets)
assert.equal(presets.length,15)
const inputFor=id=>presets.find(p=>p.id===id).input
const outcomes={}
for(const {id,input} of presets){
 const result=await post('fulfillment/preview',input)
 outcomes[id]=result.verdict
 assert.equal(result.events.length,input.steps.length)
}
for(const id of ['confirmed','retry','cancel','limit','direct'])assert.equal(outcomes[id],'PASS')
for(const id of ['wrong','duplicate','false','rollback','unplayed','over','enroll'])assert.equal(outcomes[id],'FAIL')
for(const id of ['truncated','timeout','unavailable'])assert.equal(outcomes[id],'REVIEW')
await post('fulfillment/preview',{...inputFor('retry'),steps:[{action:'INVALID'}]},400)
const save={input:inputFor('rollback'),requestId:randomUUID()}
const ids=await Promise.all([1,2,3].map(()=>post('fulfillment/save',save)))
assert.equal(new Set(ids.map(item=>item.id)).size,1)
const detail='trials/fulfillment/'+ids[0].id
const frozen=await get(detail)
assert.equal(frozen.result.verdict,'FAIL')
assert.equal(frozen.result.metrics.active,0)
assert.equal(frozen.result.metrics.writes,1)
assert.equal((await get('trials/fulfillment')).entries.filter(e=>e.id===frozen.id).length,1)
await post('fulfillment/save',{...save,input:inputFor('confirmed')},409)
assert.deepEqual(await get(detail),frozen)
assert.equal(await response('trials/perturbation/'+frozen.id),404)
assert.equal(await response('trials/replay'),400)
assert.equal(await response('trials/fulfillment?page=-1'),400)
console.log('通过电话反例、15 条沙箱路径、并发重试、跨试验读回与原失败保留')

const samples=(await get('perturbation/sources')).filter(s=>s.demo).map(s=>s.id)
assert.equal(samples.length,3)
const input={samples,kind:'NOISE',seed:42,rate:40,level:3000,authorized:false}
const preview=changes=>post('perturbation/preview',{...input,...changes})
const result=await preview({})
assert.equal(result.groups,3)
assert.equal(result.triggered,3)
assert.deepEqual(await preview({}),result)
assert.notEqual((await preview({seed:43})).rows[0].changed,result.rows[0].changed)
const notApplied=await preview({rate:0})
assert.equal(notApplied.triggered,0)
assert.equal(notApplied.lossB,null)
assert.ok(notApplied.rows.every(r=>r.original===r.changed&&r.delta===null))
const silent=await preview({kind:'DROP',level:0,rate:100})
assert.equal(silent.lossA,100)
assert.equal(silent.lossB,100)
assert.ok((await preview({kind:'MULAW',level:0,rate:100})).triggered>0)
await post('perturbation/preview',{...input,rate:'1'},400)
await post('perturbation/preview',{...input,level:8888},400)
const original={input,stamp:result.stamp,sample:samples[0],changed:false}
const clean=await post('perturbation/audio',original)
const altered=await post('perturbation/audio',{...original,changed:true})
assert.equal(Buffer.from(clean.wav,'base64').toString('ascii',0,4),'RIFF')
assert.notEqual(clean.wav,altered.wav)
await post('perturbation/audio',{...original,stamp:'changed'},409)
const packet={input,stamp:result.stamp,requestId:randomUUID()}
await post('perturbation/save',{...packet,input:{...input,seed:14}},409)
const stored=await post('perturbation/save',packet)
assert.deepEqual(await post('perturbation/save',packet),stored)
const snapshot=await get('trials/perturbation/'+stored.id)
assert.deepEqual(snapshot.result,result)
assert.ok(!JSON.stringify(snapshot).includes(clean.wav))
assert.equal(snapshot.input.authorized,false)
let clip=await sample(tone(.21+parseInt(seed.slice(0,4),16)/1000000))
const own={...input,samples:[clip.id]}
await post('perturbation/preview',own,400)
const trial=await preview({...own,authorized:true})
assert.equal(trial.groups,1)
await post('perturbation/audio',{input:own,stamp:trial.stamp,sample:clip.id,changed:false},400)
console.log('通过同源配对、三种干扰、零命中、固定种子、WAV 对听、试听授权和保存后读回')

const echo=await register('ECHO','回环')
for(const mode of ['PHONE','PCMA']){
 const plan={title:'电话验证 '+seed,mode,targets:[echo.id],samples:[clip.id],repeats:1,basis:'',basisSlot:''}
 const preflight=await post('preflight',plan)
 assert.ok(!preflight.external&&preflight.estimate===0)
 const packet={input:plan,signature:preflight.signature,budget:0,authorized:false,requestId:randomUUID()}
 const {jobId}=await post('jobs',packet,202)
 const report=await complete(jobId)
 assert.equal(report.status,'COMPLETED',report.notice)
 const call=await get('calls/'+report.rows[0].a.id)
 const {phone,observer}=call.result.trace
 assert.equal(observer,'loopback')
 assert.equal(phone.length,2)
 assert.deepEqual(phone.map(p=>p.side).sort(),['callee','caller'])
 for(const p of phone){
  assert.equal(p.codec,mode==='PHONE'?'PCMU':'PCMA')
  assert.ok(p.packets.decoded>0&&p.media.firstVoiceMs!=null)
  assert.ok(p.signal.connectedMs!=null&&p.signal.byeMs!=null)
  assert.equal(p.packets.afterBye,null)
 }
 assert.ok((await get('phone/check/calls')).some(x=>x.id===call.id&&x.measured))
}
console.log('通过两种编码的本机回环、双端信令、首声、挂断、末包缺证和原通话读回')

for(const [name,key] of [['委派中撤销','CANCEL'],['未说完的承诺','PROMISE']]){
 const scene=scenes.find(s=>s.name===name)
 const input={kind:'DUPLEX',title:'本机履约验证 '+seed,seconds:2,customer:echo.id,assistant:echo.id,
  opener:clip.id,goal:scene.customer,instruction:scene.assistant,rubric:scene.target}
 const plan=await post('lab/preview',input)
 assert.ok(!plan.external&&plan.estimate===0)
 const {id}=await post('lab/jobs',{input,signature:plan.signature,budget:0,authorized:false,requestId:randomUUID()},202)
 const task=await waitFor('lab/jobs/'+id,x=>!['QUEUED','RUNNING','STOPPING'].includes(x.status))
 assert.equal(task.status,'COMPLETED')
 const evidence=await get('fulfillment/lab/'+id)
 assert.equal(evidence.scenario,key)
 assert.equal(evidence.verdict,'REVIEW')
 assert.equal(evidence.metrics.writes,null)
 assert.ok(!JSON.stringify(evidence).includes(input.goal))
}
console.log('通过原对练卡与历史只读核验，未把文字命中计入真实工具回执')
