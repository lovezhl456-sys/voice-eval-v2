import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {get,post,url} from '../support/instance.mjs'
import {add,three,cancel,query,finish,run,detail,pair,freeze,access,source} from './fixtures.mjs'

const scenes=[three(false),three(true),cancel('BEFORE'),cancel('IN_FLIGHT')]
const inputs=await Promise.all(scenes.map((s,i)=>add(s,'步骤 '+(1+i))))
const ids=inputs.map(i=>i.id), payload=await query(ids)
const [a,b]=await Promise.all([post('media/jobs',payload),post('media/jobs',payload)])
assert.equal(a.id,b.id)
await post('media/jobs',{...payload,repeats:2},409)
await post('media/jobs',{...payload,requestId:randomUUID(),build:'旧页面'},409)
const results=await finish(a.id)
assert.deepEqual(results.counts,{PASSED:4},JSON.stringify(results.rows.map(r=>[r.note,r.outcome,r.checks,r.summary?.gaps])))
const rows=results.rows, traces=await Promise.all(rows.map(r=>detail(r.id)))
const read=async id=>{
 const file=await fetch(url+'api/media/runs/'+id+'/track?channel=assistant')
 assert.equal(file.status,200)
 const bytes=Buffer.from(await file.arrayBuffer())
 assert.equal(bytes.subarray(0,4).toString(),'RIFF')
 const start=bytes.indexOf('data')+8
 return new Int16Array(bytes.buffer,bytes.byteOffset+start,(bytes.length-start)/2)
}
const waves=await Promise.all(rows.map(r=>read(r.id)))
assert.deepEqual(waves[0],waves[1])
assert.equal(waves[0].length,960)
for(let n=0;n<960;n++)assert.equal(waves[0][n],1400+Math.floor(n/320)*100)
for(let n=0;n<320;n++){
 assert.equal(waves[2][n],0)
 assert.equal(waves[3][n],1400)
}
for(const [i,[w,c,p]] of [[960,0,0],[960,0,0],[0,640,320],[320,320,0]].entries()){
 const r=traces[i].summary
 assert.deepEqual([r.total.written,r.total.cleared,r.padding],[w,c,p])
 assert.equal((await access(rows[i].id)).restorable,true)
}
assert.deepEqual(traces.slice(0,2).map(d=>d.summary.peak),[320,640])
const diff=await pair(rows[0].id,rows[1].id)
assert.deepEqual([diff.write.left,diff.write.right,diff.write.frame,diff.pcm,diff.result],['0','320',0,null,null])
assert.equal((await pair(rows[2].id,rows[3].id)).pcm.sample,0)
const checkpoints=[]
for(const step of [1,3,4,5,2,0,3,4,5,6]){
 const cursor=await get('media/runs/'+rows[3].id+'/cursor?step='+step)
 assert.deepEqual(cursor.current,traces[3].steps[step-1]??null)
 assert.deepEqual(cursor.next,traces[3].steps[step]??null)
 if(checkpoints[step])assert.equal(cursor.prefix,checkpoints[step])
 checkpoints[step]=cursor.prefix
}
assert.equal(traces[3].steps[4].balance.inFlight,320)
const pack=await get('media/export/scene/'+ids[0])
assert.deepEqual(await post('media/import',pack),scenes[0])
await post('media/import',{...pack,version:99},400)
await post('media/import',{...pack,scene:{...pack.scene,uri:'forbidden'}},400)
await post('media/import',{...pack,scene:{...pack.scene,events:[]}},400)
const report=await get('media/export/diagnosis/'+rows[1].id+'?left='+rows[0].id+'&from=0&through=0')
assert.ok(report.sides.every(s=>s.steps.every(e=>e.frame===0)))
assert.ok(!JSON.stringify(report).includes(rows[0].id))
await post('media/import',report,400)
const suite=await freeze(rows.map((row,index)=>({scene:row.scene,baseline:row.id,failure:'',
 expect:[{frame:0,action:'WRITE',field:'pending',min:[0,320,0,0][index],max:[0,320,0,0][index]}]})))
const check=await run([],{suite:suite.id,repeats:2})
assert.deepEqual([check.inputs,check.executions,check.counts],[4,8,{PASSED:8}])
const originals=await Promise.all(['STREAM','FISH'].map(t=>add(source(t),'原投递 '+t)))
const received=await run(originals.map(v=>v.id),{mode:'LOOP'})
const evidence=[]
for(const row of received.rows){
 const actual=await detail(row.id)
 const m=actual.transport
 assert.deepEqual([m.received,m.written,m.enqueued,m.terminal,m.gaps],[32,32,32,true,0])
 assert.ok(actual.received.every(r=>r.elapsedUs!=null))
 assert.equal((await access(row.id)).restorable,true)
 const item=await post('media/derive',{requestId:randomUUID(),title:'实到次序',run:row.id})
 assert.deepEqual([item.origin,item.parent],[row.id,row.scene])
 const [copy]=(await run([item.id])).rows
 const d=await detail(copy.id)
 assert.deepEqual(d.snapshot,actual.snapshot)
 assert.deepEqual(await read(copy.id),await read(row.id))
 assert.deepEqual(d.received.map(r=>[r.frame,r.phase]),actual.received.map(r=>[r.frame,r.phase]))
 evidence.push({protocol:row.protocol,frames:m.received,packets:actual.received.length,first:actual.received[0].frame,pcm:d.summary.pcmHash})
}
console.log('PASS media engineering',JSON.stringify({batch:a.id,original:received.job.id,suite:suite.id,peak:[320,640],checkpoints,evidence}))
