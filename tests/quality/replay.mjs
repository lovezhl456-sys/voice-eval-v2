import assert from 'node:assert/strict'
import {post,get,seed,register,packet,complete} from '../support/instance.mjs'
import {trackForm,timingPoint} from '../support/label-fixture.mjs'
const id=(await post('labels/tracks',trackForm('同源复测'+seed))).ids[0]
const entry='labels/'+id
const samples=[]
let version=1
async function make(action,startMs,untilMs=null,window={}){
 const item={...timingPoint,startMs}
 await post(entry,{version,index:0,item,action,untilMs})
 version++
 const request={version,index:0,fromMs:0,toMs:1800,title:action+seed+version,expected:'',instruction:'',...window}
 const preview=await post(entry+'/cases/preview',request)
 samples.push((await post(entry+'/cases',{request,signature:preview.signature})).sample)
}
await make('WAIT',0,1300)
// 620 ms 外仍有声音，但客户到 1300 ms 才重新开口。只查停顿与要求验证续说是两种问题。
await make('WAIT',0,620,{waitMode:'pause'})
await make('WAIT',0,620)
await make('WAIT',0,620,{waitMode:'confirmed',resumeEndMs:1780})
await make('STOP',300)
assert.equal(new Set(samples.map(s=>s.spec.clips[0])).size,1)
assert.equal(new Set(samples.map(s=>s.fingerprint)).size,5)
assert.equal(JSON.parse(samples[1].spec.rule).labelEvent.pauseOnly,true)
assert.equal(JSON.parse(samples[3].spec.rule).labelEvent.resumeEnd,1780)
const targets=[(await register('ECHO','首版')).id,(await register('ECHO','次版')).id]
const plan=await packet({title:'同声三判'+seed,mode:'DIRECT',targets,samples:samples.map(s=>s.id),repeats:1})
const job=(await post('jobs',plan,202)).jobId
const report=await complete(job)
assert.equal(report.status,'COMPLETED')
assert.equal(report.plan.rules,'audio-9.2')
const expected=['EARLY','TIMELY','REVIEW','REVIEW','NO_OVERLAP']
assert.deepEqual(report.rows.map(r=>r.a.result.verdict),expected)
assert.deepEqual(report.rows.map(r=>r.b.result.verdict),expected)
assert.ok(report.rows[3].a.result.events.some(e=>e.type==='label.continuation'&&e.text.includes('1780')))
const listing=await get('timing/batches')
assert.equal(listing.find(b=>b.id===job).casesCount,5)
const ids=report.rows.flatMap(r=>[r.b.id,r.a.id])
const reviews=await post('timing/review',ids)
assert.deepEqual(reviews.map(v=>v.id),ids)
assert.deepEqual(reviews.map(v=>v.timing.result.verdict),expected.flatMap(v=>[v,v]))
assert.ok(reviews.every(v=>v.source.id===id&&v.source.position===0&&v.waves.customer.length===360&&v.waves.assistant.length===360))
assert.equal(reviews[2].timing.result.resumeEndMs,null)
assert.equal(reviews[6].timing.result.resumeEndMs,1780)
assert.ok(!JSON.stringify(reviews).includes(timingPoint.notes))
await post('timing/review',[],400)
await post('timing/review',[ids[0],ids[0]],400)
await post('timing/review',Array.from({length:13},(_,i)=>String(i)),400)
const noEvidence=(await post('timing/review',['missing-'+seed]))[0]
assert.ok(!noEvidence.waves&&!noEvidence.timing&&noEvidence.notice)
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
const recognition=(await post('timing/review',[r.rows[0].a.id]))[0]
assert.ok(recognition.waves&&!recognition.timing&&recognition.action==='ASR')
assert.ok(!JSON.stringify(recognition).includes('不可以'))
assert.deepEqual((await get('jobs/'+job)).rows.map(r=>r.a.result),report.rows.map(r=>r.a.result))
console.log('通过：同一原声、两版回声各自复现抢答、停顿、续说待核与未形成重叠，均仅一个独立输入。旧报告逐项不变。复听定位、识别无证据转人工通过。')
