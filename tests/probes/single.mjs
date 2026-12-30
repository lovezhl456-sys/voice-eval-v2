import {read,write,target,shortFlow,order,confirm,finish,track,fields} from './fixture.mjs'
import {endpoint,facts,hash} from './endpoint.mjs'
import assert from 'node:assert/strict'
const a=await endpoint('甲'),b=await endpoint('乙')
try{
 const t1=await target(a),t2=await target(b,''),flow=await shortFlow()
 for(const port of [0,65536,1.2])await write('targets',{...fields(a),port},400)
 for(const uri of ['sip:x@127.0.0.1:5160;transport=tcp','sip:user:pw@127.0.0.1:1234'])await write('targets/parse',{uri},400)
 assert.equal(a.calls.length+b.calls.length,0)
 const hashes=new Set()
 for(const [target,e,mode] of [[t1,a,'normal'],[t2,b,'silent'],[t1,a,'reorder'],[t1,a,'busy']]){
  e.state.mode=mode
  const sent=await confirm(await order(target,flow))
  const [t,again]=await Promise.all([write('requests',sent,202),write('requests',sent,202)])
  assert.equal(t.requestId,again.requestId)
  await write('requests',{...sent,ref:crypto.randomUUID()},409)
  const {call,report}=await finish(t)
  const r=facts(e.calls.at(-1))
  console.log(mode,call.id,call.result,call.observation,call.sent,call.recording,r.uri,r.payloadHash)
  assert.equal(r.uri,target.uri)
  if(mode==='busy'){
   assert.equal(call.result,'BUSY');assert.equal(call.sent,0);assert.equal(call.recording,'NONE')
  }else{
   assert.equal(call.sent,32);assert.equal(r.frames,32)
   assert.equal(report.timing.payloadHash,r.payloadHash)
   assert.equal(hash((await track(call.id,'CALLER')).subarray(44)),flow.manifest.pcmHash)
   assert.ok((await track(call.id,'REMOTE')).length>44)
   hashes.add(r.payloadHash)
   if(mode==='silent')assert.equal(call.observation,'SILENT')
   if(mode==='reorder')assert.deepEqual([report.rx.gaps,report.rx.recovered,report.rx.missing],[2,1,1])
  }
  const log=await read('calls/'+call.id+'/events')
  assert.equal(log.at(-1).seq,call.eventSeq)
 }
 assert.equal(hashes.size,1);assert.deepEqual([a.calls.length,b.calls.length],[3,1])
 console.log('通过 固定流程 A/B/A、原始载荷、分机、忙线、双轨、乱序回补、幂等和冲突。')
}finally{a.close();b.close()}
