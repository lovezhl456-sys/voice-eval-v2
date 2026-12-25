import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {sample,post,register,packet,complete,get} from './support/instance.mjs'
import tone from './support/tone.cjs'
import {save,start,submit,finish,result} from './support/regression.mjs'

let count=0,failNext=false
const http=createServer((req,res)=>{
 req.resume()
 if(++count===4||failNext){failNext=false;res.statusCode=503;res.end();return}
 res.setHeader('Content-Type','audio/wav');res.end(tone())
})
await new Promise(done=>http.listen(0,'127.0.0.1',done))
try{
 const answer='http://127.0.0.1:'+http.address().port+'/test'
 const a=await register('WAV','a',{answer,reserve:0.03})
 const b=await register('WAV','b',{answer,reserve:0.04})
 const input={title:'精确补跑',mode:'DIRECT',samples:[(await sample()).id],targets:[a.id,b.id],repeats:2}
 const id=(await post('jobs',await packet(input),202)).jobId
 const before=await complete(id)
 assert.equal(before.missing.length,1)
 assert.equal(count,4)
 const selection={job:id,runs:[before.missing[0].id]}
 const retry={...input,selection}
 const plan=await post('preflight',retry)
 assert.equal(plan.estimate,.03)
 assert.equal(plan.total,1)
 assert.equal(plan.steps.filter(s=>s.reuse).length,3)
 await post('preflight',{...retry,repeats:1},400)
 await post('preflight',{...retry,selection:{job:id,runs:[before.rows[0].a.id]}},400)
 const p=await packet(retry)
 await post('jobs',{...p,budget:.02},400)
 const [one,two]=await Promise.all([post('jobs',p,202),post('jobs',p,202)])
 assert.equal(one.jobId,two.jobId)
 const after=await complete(one.jobId)
 assert.equal(after.finished,1)
 assert.equal(count,5)
 assert.equal(after.rows[0].a.id,before.rows[0].a.id)
 assert.equal(after.missing.length,0)
 assert.equal((await get('jobs/'+id)).missing.length,1)
 assert.deepEqual(await get('regression-recheck/'+one.jobId),[])
 // 指定非默认门槛，确认补跑只取原回归条件，跨批和同批重采两种范围保持分开。
 const source=await register('ECHO','原基线')
 const settings={name:'补跑保留条件 '+source.id,mode:'DIRECT',samples:input.samples,targets:[source.id],repeats:2}
 const first=await save(settings)
 const initial=await finish((await start(first)).id)
 const baseline={job:initial.run.tasks[0].id,slot:'A'}
 const gate={minInputs:29,passPct:91,regressions:1,failurePct:4,unknownPct:3,latencyDeltaMs:217,assessment:'TIMING',hearingPolicy:'STRICT'}
 for(const rerun of [false,true]){
  const plan=await save({...settings,rerun,baseline,gate,name:settings.name+' '+rerun,targets:[b.id]})
  failNext=true
  const run=await start(plan,submit(plan,{authorized:true,budget:1}))
  const snapshot=await finish(run.id)
  const parent=await get('jobs/'+snapshot.run.tasks[0].id)
  assert.equal(parent.missing.length,1)
  const p=parent.plan
  const q={title:'仅补失败',mode:p.mode,samples:p.samples,targets:p.targets,repeats:p.repeats,
    basis:p.basis,basisSlot:p.basisSlot,selection:{job:parent.id,runs:[parent.missing[0].id]}}
  const fixed=await complete((await post('jobs',await packet(q),202)).jobId)
  assert.equal(fixed.finished,1)
  const path='regression-recheck/'+fixed.id
  assert.deepEqual(await get(path+'?candidate=C'),[])
  const [repeat]=await get(path)
  assert.equal(repeat.run,run.id)
  assert.equal(repeat.origin,parent.id)
  assert.equal(repeat.version,1)
  assert.equal(repeat.added,1)
  assert.equal(repeat.reused,rerun?3:1)
  assert.equal(repeat.request.range,rerun?'ALL':'FOLLOWUP')
  assert.deepEqual(repeat.request.lines,[rerun?{job:fixed.id,slot:'A'}:baseline,{job:fixed.id,slot:'B'}])
  assert.deepEqual(repeat.request.gate,snapshot.report.pairs[0].request.gate)
  assert.equal(repeat.request.gate.minInputs,29)
  const revised=await post('compare',repeat.request)
  assert.equal(revised.complete,2)
  assert.deepEqual(await result(run.id),snapshot.report)
 }
 console.log('通过：四通中失败一通，补跑仅调用一次，引用三通，授权按一通核算，拒绝改遍数和成功项，原批次保留。')
}finally{http.closeAllConnections();http.close()}
