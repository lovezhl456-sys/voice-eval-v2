import assert from 'node:assert/strict'
import {post,get,seed,register,packet,complete} from '../support/instance.mjs'
import {trackForm,timingPoint} from '../support/label-fixture.mjs'
const id=(await post('labels/tracks',trackForm('同源复测'+seed))).ids[0]
const entry='labels/'+id
const samples=[]
let version=1
async function make(action,startMs,untilMs=null){
 const item={...timingPoint,startMs}
 await post(entry,{version,index:0,item,action,untilMs})
 version++
 const request={version,index:0,fromMs:0,toMs:1800,title:action+seed+version,expected:'',instruction:''}
 const preview=await post(entry+'/cases/preview',request)
 samples.push((await post(entry+'/cases',{request,signature:preview.signature})).sample)
}
await make('WAIT',0,1300)
await make('WAIT',0,620)
await make('STOP',300)
assert.equal(new Set(samples.map(s=>s.spec.clips[0])).size,1)
assert.equal(new Set(samples.map(s=>s.fingerprint)).size,3)
const targets=[(await register('ECHO','首版')).id,(await register('ECHO','次版')).id]
const plan=await packet({title:'同声三判'+seed,mode:'DIRECT',targets,samples:samples.map(s=>s.id),repeats:1})
const job=(await post('jobs',plan,202)).jobId
const report=await complete(job)
assert.equal(report.status,'COMPLETED')
assert.deepEqual(report.rows.map(r=>r.a.result.verdict),['EARLY','TIMELY','NO_OVERLAP'])
assert.deepEqual(report.rows.map(r=>r.b.result.verdict),['EARLY','TIMELY','NO_OVERLAP'])
const compared=await post('compare',{lines:[{job,slot:'A'},{job,slot:'B'}],gate:null})
assert.deepEqual(compared.columns.map(x=>x.inputs),[1,1])
const run=report.rows[0].a
const settings={name:'复核'+seed,lang:'zh',split:'evaluation',allowed:false,assignee:'甲',rights:'隔离',samples:[]}
const record=(await post('labels/calls',{settings,run:run.id,turn:1,atMs:820})).ids[0]
const data=(await get('labels/'+record)).data
assert.equal(data.sourceCall.atMs,820);assert.equal(data.sourceCall.run,run.id)
assert.equal(data.items.length,0)
await post('labels/calls',{settings,run:run.id,turn:99,atMs:820},400)
await post('labels/calls',{settings,run:run.id,atMs:9900000},400)
await post(entry,{index:0,version,item:{...timingPoint,status:'transcribed',text:'不可以'}})
const req={version:version+1,index:0,purpose:'text',fromMs:0,toMs:500,title:'识别'+seed,expected:'',instruction:''}
const p=await post(entry+'/cases/preview',req)
const asr=await post(entry+'/cases',{request:req,signature:p.signature})
const asrPlan=await packet({title:'识别证据'+seed,mode:'DIRECT',targets:[targets[0]],samples:[asr.sample.id],repeats:1})
const r=await complete((await post('jobs',asrPlan,202)).jobId)
assert.equal(r.rows[0].a.result.verdict,'REVIEW')
assert.ok(r.rows[0].a.result.events.some(e=>e.type==='label.noTranscript'))
assert.deepEqual((await get('jobs/'+job)).rows.map(r=>r.a.result),report.rows.map(r=>r.a.result))
console.log('通过：同一原声、两版回声各自复现抢答、等待与未形成重叠，均仅一个独立输入。旧报告逐项不变。复听定位、识别无证据转人工通过。')
