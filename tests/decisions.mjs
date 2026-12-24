// 隔离测试。复用示例原声，普通回声任务绝不能证明回答正确。
import {strict as assert} from 'node:assert'
import {randomUUID} from 'node:crypto'
import {get,post,url,seed,register,packet,waitFor,complete} from './support/instance.mjs'

const demo=await complete((await post('demo',{requestId:randomUUID(),basis:''},202)).jobId)
const audio=await fetch(url+'api/audio/'+demo.rows[0].a.caller)
assert.ok(audio.ok)
const wav=await audio.blob(),samples=[]
for(let i=1;i<=20;i++){
 const data=new FormData()
 data.set('title','相同原声 '+i);data.set('mode','SINGLE')
 data.set('expected','预约第'+i+'日')
 data.append('files',wav,'input.wav')
 samples.push(await post('samples',data))
}
assert.equal(new Set(samples.map(x=>x.spec.clips[0])).size,1)
assert.equal(new Set(samples.map(x=>x.fingerprint)).size,20)
const targets=[(await register('ECHO','A01')).id,(await register('ECHO','B01')).id]
const plan=await packet({mode:'DIRECT',targets,title:'重复来源 '+seed,samples:samples.map(v=>v.id),repeats:1})
const id=(await post('jobs',plan,202)).jobId
const batch=await waitFor('jobs/'+id,v=>!['RUNNING','QUEUED','STOPPING'].includes(v.status),1600)
assert.equal(batch.status,'COMPLETED')
assert.equal(batch.finished,40)
const lines=['A','B'].map(slot=>({job:id,slot}))
const report=gate=>post('compare',{lines,gate})
const first=await report(null)
const b=first.columns[1]
assert.equal(b.inputs,1)
assert.equal(b.judged,0);assert.equal(b.unknown,20)
assert.equal(b.good,0);assert.equal(b.decision,'待验证')
assert.ok(b.pending.includes('独立输入不足'))
const lax={...first.gate,minInputs:1,passPct:0,unknownPct:100}
assert.equal((await report(lax)).columns[1].decision,'待验证')
const gate={...first.gate,minInputs:1,assessment:'TIMING'}
const ok=await report(gate)
assert.equal(ok.columns[1].decision,'时序通过')
const freeze={title:seed,request:{lines,gate},revision:ok.revision}
const snap=await post('decisions',freeze)
await post('decisions',{...freeze,request:{lines,gate:{...gate,minInputs:100}}},409)
await post('decisions',{...freeze,request:{lines:[...lines].reverse(),gate}},409)
const run=batch.rows[0].b.id
const {id:panel}=await post('blind',{runs:[run],name:'意见分歧 '+seed})
const vote={panel,turn:1,reviewer:'测试甲',verdict:'FAIL',grades:{},note:'内容需核对',previous:0,severe:false}
const save=v=>post('calls/'+run+'/votes',{...vote,...v})
const column=async change=>(await report({...gate,...change})).columns[1]
await save({})
assert.equal((await column()).decision,'待验证')
await save({reviewer:'测试乙',verdict:'PASS'})
const conflict=await column({minHearing:1})
assert.equal(conflict.conflicts,1)
assert.equal(conflict.decision,'待验证')
await save({reviewer:'裁决'})
assert.equal((await column()).adjudicatedFail,1)
assert.equal((await column()).decision,'不通过')
assert.equal((await column({hearingPolicy:'COVERAGE'})).decision,'时序通过')
await post('decisions',freeze,409)
const review=(await get('calls/'+run)).history.find(h=>h.reviewer==='测试甲')
await save({previous:review.id,verdict:'PASS'})
assert.equal((await column()).decision,'时序通过')
assert.equal((await get('blind/'+panel)).rows[0].decision,'PASS')
await save({panel:'',reviewer:'独立评审',severe:true})
assert.equal((await column({hearingPolicy:'COVERAGE'})).decision,'不通过')
const before=await report(gate)
const latest=(await get('calls/'+run)).history[0]
await save({panel:'',reviewer:'独立评审',severe:true,note:'仅修改备注',previous:latest.id})
await post('decisions',{...freeze,revision:before.revision},409)
const other=batch.rows[1].b.id
const previous=await report(gate)
await post('runs/'+other+'/review',{verdict:'ISSUE',note:'需重听'})
assert.equal((await column()).quickPending,1)
await post('decisions',{...freeze,revision:previous.revision},409)
await post('runs/'+other+'/review',{verdict:'OK',note:'已确认'})
assert.equal((await column()).quickPending,0)
assert.equal((await get('decisions/'+snap.id)).columns[1].decision,'时序通过')
console.log('通过：同声 20 题仅算 1 个独立输入，内容待验证、仅时序单列。门槛、版本、裁决和仅备注更新均能使旧快照确认失效。')
