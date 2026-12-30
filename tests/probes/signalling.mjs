import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {read,write,target,shortFlow,submit,order,finish} from './fixture.mjs'
import {endpoint,facts} from './endpoint.mjs'
import {writeFileSync} from 'node:fs'

const e=await endpoint('信令异常')
const results=[]
try{
 const t=await target(e),v=await shortFlow(),o=await order(t,v)
 const deferred=await submit({...o,kind:'AT',dueMs:Date.now()+3500})
 const stop=q=>write('requests/'+q.requestId+'/stop',{})
 await Promise.all([stop(deferred),stop(deferred)])
 assert.equal((await read('requests/'+deferred.requestId)).state,'CANCELLED')
 const modes=[
  ['busy','BUSY'],['reject','REJECTED'],['auth','AUTH_REQUIRED'],['badCodec','NEGOTIATION_FAILED'],
  ['badMedia','NEGOTIATION_FAILED'],['none','COMPLETED','NO_RTP'],['silent','COMPLETED','SILENT'],
  ['badRtp','COMPLETED','UNDECODABLE'],['untrusted','COMPLETED','UNTRUSTED'],
  ['repeat','COMPLETED'],['noAck','COMPLETED'],['lateRing','CANCELLED'],['ring','CANCELLED'],['race','CANCELLED'],
  ['stop','STOPPED'],['timeout','TIMEOUT'],['normal','COMPLETED']]
 for(const [mode,outcome,observed] of modes){
  e.state.mode=mode
  const count=e.calls.length
  const ticket=await submit(o)
  if(['ring','lateRing','race','stop'].includes(mode)){
   for(let i=0;i<300&&(e.calls.length<=count||(mode==='stop'&&e.calls.at(-1).at.length<5));i++)await sleep(10)
   assert.equal(e.calls.length,count+1)
   await Promise.all([stop(ticket),stop(ticket)])
  }
  const data=await finish(ticket)
  const {call,report}=data
  const log=await read('calls/'+call.id+'/events')
  const receiver=facts(e.calls.at(-1))
  const seq=receiver.signals.map(x=>x[0].split(' ')[0])
  const result={mode,call,receiver,events:log,rx:report?.rx,release:report?.release}
  results.push(result)
  console.log(mode,call.id,call.result,call.delivery,call.observation,call.sent,seq.join(' '),report?.release)
  assert.equal(e.calls.length,count+1)
  assert.equal(call.result,outcome)
  assert.equal(call.sent,receiver.frames)
  if(observed)assert.equal(call.observation,observed)
  if(['none','silent','badRtp','untrusted'].includes(mode)){
   assert.equal(report.rx.firstVoiceMs,null);assert.equal(call.sent,32)
   assert.equal(data.tracks.some(x=>x.role==='REMOTE'),mode==='silent')
  }
  if(outcome==='NEGOTIATION_FAILED'||mode==='race')assert.ok(seq.includes('ACK')&&seq.includes('BYE'))
  if(['BUSY','REJECTED','AUTH_REQUIRED','TIMEOUT','NEGOTIATION_FAILED','CANCELLED'].includes(outcome)){
   assert.equal(call.sent,0);assert.equal(data.tracks.length,0)
  }
  if(mode==='stop')assert.ok(call.sent>=5&&call.sent<32)
  if(mode==='repeat'||mode==='race')assert.equal(seq.filter(k=>k==='ACK').length,2)
  if(mode==='timeout'){assert.ok(!seq.includes('CANCEL'));assert.ok(seq.filter(x=>x==='INVITE').length>1)}
  if(mode==='noAck')assert.equal(report.release,'UNKNOWN')
  if(mode==='lateRing'){
   const types=log.map(s=>s.signal.kind)
   assert.ok(types.indexOf('CANCEL_PENDING')<types.indexOf('RINGING')&&types.indexOf('RINGING')<types.indexOf('CANCEL'))
  }
  const delta=await read('calls/'+call.id+'/events?after=1')
  assert.deepEqual(delta,log.slice(1))
  assert.deepEqual(log.map(x=>x.seq),log.map((_,i)=>i+1))
  assert.equal((await read('calls?id='+call.id+'&result='+outcome)).rows[0].id,call.id)
 }
 assert.equal(e.calls.length,modes.length)
 console.log('通过 取消竞争、重复应答、拆线、信令拒绝、无媒体、错源、解码失败、重复停止、释放与查询')
}finally{
 if(process.env.PROBE_SIGNALS)writeFileSync(process.env.PROBE_SIGNALS,JSON.stringify(results,null,1))
 e.close()
}
