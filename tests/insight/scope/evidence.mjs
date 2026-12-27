import assert from 'node:assert/strict'
import {fixture} from './fixture.cjs'
import {analyze,evidence,delayOf} from '../../../frontend/src/analysis/inspection/data.js'
import {metrics} from '../../../frontend/src/analysis/inspection/metrics.js'
import {familyStats} from '../../../frontend/src/analysis/inspection/compare.js'
import {firstReport} from '../../../frontend/src/analysis/inspection/provenance/retry.js'
import {clear,resolve} from '../../../frontend/src/analysis/inspection/range/selection.js'
import {consistent} from '../../../frontend/src/analysis/inspection/provenance/consistency.js'

const data=fixture(2,2)
const job=data.job('now','C'),old=data.job('base','C')
const group=[{trials:[{rows:[0,1]},{rows:[2,3]}]}]
for(const col of job.scopeAnalysis.columns)col.stability=group
const x=job.rows[0]
const before=old.rows[0]
const failed=r=>Object.assign(r,{status:'FAILED',result:{verdict:'ERROR'},assistant:null})
failed(before.b)
failed(old.rows[1].b)
failed(job.rows[1].b)
job.scopeAnalysis.columns[1].items[0].reused=true
old.scopeAnalysis.columns[1].items[2].change='退步'
const history=structuredClone(data.history)
history.batches[0].parent='base'
for(const row of old.rows)for(const slot of ['A','B','C']){
 const call=slot==='A'?row.a:row.b
 history.attempts.push({round:row.round,sample:row.sample,id:slot==='B'?call.id+'b':call.id,target:slot,slot,status:call.status,job:'base'})
}
history.attempts.push({job:'now',sample:x.sample,slot:'C',target:'C',round:1,id:x.b.id,status:'DONE'},
 {job:'now',sample:job.rows[1].sample,slot:'C',target:'C',round:1,id:job.rows[1].b.id,status:'FAILED'})
const v=analyze(job,new Map(),data.samples,history)
const first=await firstReport(v,async(id,k)=>{assert.equal(id,'base');assert.equal(k,'C');return old},data.samples)
assert.equal(first.job.id,'base')
const f=familyStats(v)
assert.equal(f.restored.length,1)
assert.equal(f.retried.length,2)
assert.equal(f.retried[1].latest.status,'FAILED')
const m=metrics(v,null,first)
assert.equal(m.restored.display,'1 / 2')
assert.equal(m.inputsC.distinct,1)
assert.equal(m.inputsC.count,1)
assert.equal(m.inputsC.display,"1 组 · 4 题次")
assert.equal(m.inputsC.total,4)
assert.equal(m.checkedC.display,'—')
assert.equal(m.judgedC.total,0)
const r=resolve({view:v,m,first,side:'b',metric:'restored',filters:{...clear(),state:'hit'}})
assert.equal(r.items[0].before.run.id,before.b.id)
assert.equal(r.items[0].cell.run.id,x.b.id)
assert.equal(r.items[0].cell.side,'C')
assert.equal(r.items[0].cell.reused,true)
assert.equal(r.samples.length,1)
before.b.target='wrong-version'
await assert.rejects(firstReport(v,async()=>old,data.samples),/版本/)
assert.equal(await firstReport({...v,history:{...history,truncated:true}},async()=>old,[]),undefined)
const ignored={turn:1,endMs:100,voiceMs:180,needsAnswer:true}
const transcript={id:'local',local:{turns:[]}}
const inspection={run:x.a.id,eligible:true,scan:{turns:[ignored]},opinions:[],rubrics:[],tasks:[transcript,
 {turn:1,id:'judge',source:'local',result:{evidence:{outcome:'OFF_TOPIC',guarded:true,ratings:{subject:'NO'}},cue:{useful:{ms:210}}}}]}
const read=evidence(x.a,inspection)
assert.equal(read.risks.has('content'),false)
assert.equal(read.turns[0].usefulMs,null)
assert.equal(delayOf({...ignored,usefulMs:150},'usefulMs'),null)
const noAudio=structuredClone(job)
noAudio.rows[0].a.assistant=null
const view=analyze(noAudio,new Map(),data.samples)
assert.equal(view.rows[0].first.known,false)
const coverage=metrics(view,v)
assert.equal(coverage.coveredA.count,0)
assert.equal(coverage.assessedA.count,0)
assert.equal(coverage.repairedA.count,0)
for(const metric of Object.values(coverage)){
 assert.equal(metric.count,metric.entries.filter(x=>x.state==='hit').length)
 assert.equal(metric.total,metric.entries.filter(x=>x.state!=='out').length)
 assert.ok(metric.entries.filter(x=>x.state==='out').every(x=>x.reason),metric.key)
}
assert.equal(consistent({schema:1},{}),false)
console.log('通过原题多遍、同版失败、独立输入、缺轨、候选隔离、修订与零分母核对。')
