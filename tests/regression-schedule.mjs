// 仅限启用周期授权的独立测试实例。亲历一次真实分钟边界，使用回环 WAV 夹具。
import {createServer} from 'node:http'
import {strict as assert} from 'node:assert'
import {setTimeout as sleep} from 'node:timers/promises'
import tone from './support/tone.cjs'
import {get,post,register,sample,packet,complete,seed} from './support/instance.mjs'
import {save,state,finish,plans,runs} from './support/regression.mjs'

assert.equal(process.env.VOICE_REGRESSION_GRANTS,'true','仅在隔离且启用测试授权时运行')
let calls=0,release
const held=new Promise(resolve=>{release=resolve})
const server=createServer((req,res)=>{
 req.resume();calls++
 const send=()=>{res.setHeader('Content-Type','audio/wav');res.end(tone())}
 if(calls===1)release(send)
 else send()
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try{
 const a=await register('ECHO','定时基线'),b=await register('ECHO','定时对照')
 const c=await register('WAV','本机接口',{answer:'http://127.0.0.1:'+server.address().port+'/test',reserve:.03})
 const item=await sample()
 const input={mode:'DIRECT',title:seed,repeats:3,samples:[item.id],targets:[a.id]}
 const job=await complete((await post('jobs',await packet(input),202)).jobId)
 assert.equal(job.status,'COMPLETED')
 const date=new Date(Math.ceil((Date.now()+18000)/60000)*60000)
 const calendar={frequency:'DAILY',zone:'UTC',time:date.toISOString().slice(11,16),weekday:1,until:date.getTime()+4*86400000}
 const make=async (name,t)=>{
  const settings={name:name+seed,mode:'DIRECT',repeats:3,samples:[item.id],targets:[t.id],
   baseline:{job:job.id,slot:'A'},calendar}
  const plan=await save(settings)
  const current=await state(plan,'ACTIVE')
  assert.equal(current.nextDue,date.getTime())
  const detail=await get(plans+'/'+plan.id)
  assert.equal(detail.upcoming.length,3)
  return current
 }
 const signed=await make('授权可撤销',c)
 const unsigned=await make('需要确认',c)
 const expired=await make('已过期',c)
 const local=await make('本机排期',b)
 const skipped=await make('暂停排期',b)
 await state(skipped,'PAUSED')
 const grant=(p,overrides={},status=200)=>post(plans+'/'+p.id+'/grant',{
  revision:p.revision,signature:p.definition.signature,authorized:true,times:1,
  expires:date.getTime()+3600000,perRun:.09,cap:.09,...overrides},status)
 await grant(signed,{cap:.08},400)
 await grant(signed,{authorized:false},400)
 const permit=await grant(signed)
 await grant(signed,{},400)
 await grant(expired,{expires:date.getTime()-500})
 assert.equal(calls,0)
 console.log('等待 UTC 分钟触发',calendar.time,'剩余秒',Math.ceil((date-Date.now())/1000))
 const at=async plan=>(await get(runs+'?plan='+plan.id))[0]
 const alarm=Date.now()+Math.max(0,date-Date.now())+45000
 const releaseFirst=async()=>{
  const send=await held
  try{
   await post(plans+'/'+signed.id+'/revoke/'+permit.id,{})
  }finally{send()}
 }
 const revocation=releaseFirst()
 while(!await at(local)||!await at(unsigned)||!await at(expired)||!await at(signed)){
  assert.ok(Date.now()<alarm,'未生成到期轮次');await sleep(300)
 }
 const pending=await at(unsigned)
 assert.equal(pending.status,'WAITING')
 assert.equal((await at(expired)).status,'WAITING')
 assert.equal(await at(skipped),undefined)
 assert.equal((await get(runs+'/'+pending.id)).tasks.length,0)
 const ack={signature:unsigned.definition.signature,authorized:false,budget:.09}
 await post(runs+'/'+pending.id+'/confirm',ack,400)
 await post(runs+'/'+pending.id+'/confirm',{...ack,authorized:true,budget:.05},400)
 const revoked=await finish((await at(signed)).id)
 await revocation
 assert.equal(revoked.run.tasks[0].status,'INTERRUPTED')
 assert.equal(revoked.run.tasks[0].done,1)
 assert.equal(calls,1)
 assert.equal((await finish((await at(local)).id)).run.tasks[0].done,3)
 await post(runs+'/'+pending.id+'/confirm',{...ack,authorized:true})
 await post(runs+'/'+pending.id+'/confirm',{...ack,authorized:true})
 const final=await finish(pending.id)
 assert.equal(final.run.tasks.length,1);assert.equal(final.run.tasks[0].done,3)
 assert.equal(calls,4)
 await post(runs+'/'+(await at(expired)).id+'/cancel',{})
 for(const p of [signed,unsigned,expired,local,skipped])await state(p,'ENDED',true)
 console.log('通过 同分钟排期、暂停跳过、到期阻断、无授权待确认、重复确认不重复发、首通撤销后仅一通、原任务续查。')
}finally{
 server.closeAllConnections();server.close()
}
