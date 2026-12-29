import assert from 'node:assert/strict'
import {setTimeout as pause} from 'node:timers/promises'
import {loopback} from '../support/loopback-audio.mjs'
import {get,post,sample,waitFor,url} from '../support/instance.mjs'
import {extendedReply,targets,submit,finish,readCall} from './fixture.mjs'
import {playout} from '../../frontend/src/analysis/playout/evidence.js'
import {createHash} from 'node:crypto'

async function run(kind,scenario,action){
 const source=await loopback(kind,scenario)
 try{
  const systems=await targets([[kind,source]])
  const id=await submit([input.id],systems)
  return await action(id,source)
 }finally{source.close()}
}
async function track(t){
 const res=await fetch(url+'api/audio/'+t.assistant)
 assert.equal(res.status,200)
 const bytes=Buffer.from(await res.arrayBuffer())
 assert.equal(bytes.toString('ascii',0,4),'RIFF')
 assert.equal(bytes.readUInt32LE(24),16000)
 assert.equal(bytes.readUInt16LE(22),1)
 assert.equal(bytes.readUInt16LE(34),16)
 const pcm=bytes.subarray(44)
 const values=[]
 for(let i=0;i<pcm.length;i+=2){
  const value=pcm.readInt16LE(i)
  if(value)values.push(value)
 }
 return {values,length:pcm.length/2,sha:createHash('sha256').update(pcm).digest('hex')}
}
const input=await sample()
for(const kind of ['STREAM','FISH']){
 await run(kind,{frame(a,n){
  if(n===3){
   a.start();a.audio(240,1500,{alias:true,split:true})
   a.audio(240,-1500,{split:true});a.done()
  }
 }},async(id,source)=>{
  const job=await finish(id)
  assert.equal(job.status,'COMPLETED')
  const take=job.rows[0].a
  const {call,s}=await readCall(take.id)
  assert.deepEqual(s,take.result.trace.playout)
  assert.equal(s.transport,kind);assert.equal(s.sourceSamples,480)
  assert.equal(s.packets,2);assert.equal(s.total.written,320)
  assert.equal(s.total.pending,0);assert.equal(s.cause,'QUIET')
  assert.equal(playout(call.result).response,'ENDED')
  const {values,length,sha}=await track(take)
  assert.deepEqual(values,[...Array(160).fill(1500),...Array(160).fill(-1500)])
  assert.equal(length,s.total.written+s.padding)
  assert.equal(source.calls[0].frames*320,length)
  assert.doesNotMatch(JSON.stringify(s),/fixture_private_id|localhost|127\.0\.0\.1/)
  console.log('G10',kind,'分包与实轨',JSON.stringify({id,sha,length,total:s.total,end:s.endMs}))
 })
}
await run('FISH',{noClose:true,frame(a,n){if(n===4){a.start();a.audio(480);a.done()}}},async id=>{
 const job=await finish(id)
 const result=job.rows[0].a.result
 assert.equal(job.status,'COMPLETED')
 assert.equal(result.trace.playout.total.written,320)
 assert.equal(result.trace.playout.total.pending,0)
 assert.ok(result.events.some(e=>e.type==='realtime.release'))
 console.log('F11 真实回环未确认关闭，录音及计量仍可读',id)
})
for(const kind of ['STREAM','FISH']){
 await run(kind,{frame(a,n){
  if(n===1){a.start();a.audio(480)}
  if(n===12)a.close()
 }},async id=>{
  const job=await finish(id)
  const t=job.rows[0].a
  assert.equal(t.status,'FAILED')
  assert.equal(t.result.verdict,'ERROR')
  assert.equal(t.result.trace.playout.cause,'ERROR')
  assert.equal(t.result.trace.playout.total.written,320)
  assert.equal((await track(t)).length,t.result.trace.playout.endMs*16)
  console.log('T07',kind,'断开时部分轨',id,t.result.trace.playout.endMs,t.result.error)
 })
}
await run('STREAM',{noHandshake:true,frame(){throw Error('握手前收到音频')}},async(id,source)=>{
 const t=(await finish(id)).rows[0].a
 assert.equal(t.status,'FAILED')
 assert.equal(source.calls[0].frames,0)
 assert.equal(t.result.trace?.playout,undefined)
 assert.equal(playout(t.result).total,null)
 console.log('T08 握手超时无投递无队列值',id)
})
await run('STREAM',{frame(a,n){if(n===62){a.start();a.audio(480);a.done()}}},async id=>{
 const t=(await finish(id)).rows[0].a
 assert.equal(t.status,'DONE');assert.equal(t.result.trace.playout.total.written,320)
 console.log('T08 单次读取静默超时仍可接后续合法包',id)
})
await run('STREAM',{frame(a,n){if(n===3){a.start();a.audio(24000)}}},async(id,source)=>{
 await waitFor('jobs/'+id,r=>r.status==='RUNNING')
 for(let i=0;i<80&&!source.calls[0]?.outgoing.length;i++)await pause(25)
 assert.equal(source.calls[0]?.outgoing.length,1)
 await post('jobs/'+id+'/cancel',{})
 const job=await finish(id)
 assert.equal(job.status,'CANCELLED')
 assert.equal(job.rows[0].a.status,'CANCELLED')
 assert.ok(!job.rows[0].a.result)
 console.log('Q05 主动停止未补造成功记录',id)
})
const tail=await loopback('STREAM',{frame(a,n){
 if(n===30){a.start();for(let i=0;i<22;i++)a.audio(24000);a.done()}
}})
try{
 const systems=await targets([['STREAM',tail]])
 const id=await submit([await extendedReply()],systems)
 const t=(await finish(id)).rows[0].a
 const {s,call}=await readCall(t.id)
 const {values,length}=await track(t)
 const v=playout(call.result)
 assert.equal(s.cause,'LIMIT');assert.equal(v.response,'ENDED')
 assert.equal(s.total.enqueued,352000)
 assert.equal(s.total.pending,352000-values.length)
 assert.ok(s.total.pending>0)
 assert.equal(s.total.written,values.length)
 assert.equal(s.padding,length-values.length)
 assert.equal(s.endMs*16,length)
 assert.deepEqual(s,(await get('jobs/'+id)).rows[0].a.result.trace.playout)
 console.log('G01 真实投递已结束仍有待播',id,JSON.stringify(s.total))
}finally{tail.close()}
