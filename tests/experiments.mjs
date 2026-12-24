import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {sample,register,post,get,waitFor,seed} from './support/instance.mjs'
import tone from './support/tone.cjs'

const calls=[],judges=[]
const http=createServer((req,res)=>{
 const chunks=[]
 req.on('data',x=>chunks.push(x))
 req.on('end',()=>{
  const raw=Buffer.concat(chunks)
  if(req.url.endsWith('/tts')){
   res.end(tone());return
  }
  if(req.url.endsWith('/asr')){res.end(JSON.stringify({text:'收到录音',end_probability:.95}));return}
  const data=JSON.parse(raw)
  if(req.url==='/judge'){
   judges.push(data)
   res.end(JSON.stringify({score:88,decision:'PASS',confidence:.875,evidence:[{at_ms:50,text:'录音开头'}]}));return
  }
  if(req.url==='/policy'){res.end(JSON.stringify({intent:'再确认一次'}));return}
  calls.push([req.url,data.messages]);res.end(JSON.stringify({text:'模拟确认。'}))
 })
})
await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+http.address().port
const role=(kind,route)=>post('lab/roles',{kind,name:'验收'+seed,revision:'v1',config:{model:'test-role',endpoint:url+route,keyRef:'',reserve:.1}})
const actor=side=>register('CASCADE',side,{model:'test',voice:'test',asr:url+'/asr',answer:url+'/'+side,tts:url+'/tts',semantic:true,prefetch:true,reserve:.12})
async function submit(input){
 const plan=await post('lab/preview',input)
 const packet={input,signature:plan.signature,authorized:true,budget:plan.estimate,requestId:randomUUID()}
 if(plan.external)await post('lab/jobs',{...packet,authorized:false},400)
 const a=await post('lab/jobs',packet,202),b=await post('lab/jobs',packet,202)
 assert.equal(a.id,b.id)
 return a.id
}
const done=id=>waitFor('lab/jobs/'+id,x=>!['QUEUED','RUNNING','STOPPING'].includes(x.status))
try{
 const opener=await sample()
 const a=await actor('customer'),b=await actor('assistant')
 const policy=await role('POLICY','/policy'),judge=await role('JUDGE','/judge')
 assert.ok((await post('lab/probe/'+a.id,{})).message.includes('连接'))
 const plan={kind:'DUPLEX',title:'对练'+seed,seconds:5,opener:opener.id,customer:a.id,assistant:b.id,
    goal:'private-'+seed,instruction:'公开角色',ledger:'模拟确认',policy:policy.id}
 const id=await submit(plan)
 const r=await done(id)
 assert.equal(r.status,'COMPLETED',r.notice);assert.ok(r.result.answered)
 assert.equal(r.result.ledger.length,1)
 assert.ok(r.result.intentions.length>0)
 assert.ok(calls.some(([k,v])=>k==='/customer'&&JSON.stringify(v).includes(plan.goal)))
 assert.ok(!calls.filter(([k])=>k==='/assistant').some(([,v])=>JSON.stringify(v).includes(plan.goal)))
 const requests=calls.length
 const review={kind:'JUDGE',title:'听评',source:id,judge:judge.id,rubric:'检查回答',fromMs:0,toMs:3100}
 await post('lab/preview',{...review,toMs:19000},400)
 const v1=await done(await submit(review)),v2=await done(await submit(review))
 assert.equal(v1.status,'COMPLETED',v1.notice)
 assert.equal(v1.result.digest,v2.result.digest)
 assert.equal(v2.result.score,88)
 assert.equal(v1.result.evidence.at(-1).atMs,50)
 assert.equal(judges.length,2)
 assert.equal(calls.length,requests)
 assert.equal(Buffer.from(judges[0].audio.mixed,'base64').length,44+3100*32)
 assert.ok(!JSON.stringify(judges[0]).includes(plan.goal))
 const mic=await submit({kind:'MIC',title:'输入帧测试',assistant:b.id,seconds:2})
 await waitFor('lab/jobs/'+mic,x=>x.status==='RUNNING')
 const pcm=tone().subarray(44)
 let seq=0
 while(seq<10){
  const raw=Buffer.alloc(3200)
  pcm.copy(raw,0,Math.min(pcm.length,seq*3200),Math.min(pcm.length,(seq+1)*3200))
  const r=await post('lab/jobs/'+mic+'/signal',{action:'audio',seq,pcm:raw.toString('base64')})
  if(!r.waiting)seq=r.seq
  await new Promise(y=>setTimeout(y,55))
 }
 const connected=await done(mic);assert.equal(connected.status,'COMPLETED',connected.notice);assert.ok(connected.result.answered)
 console.log('通过：双向级联语音、客户策略、目标隔离、模拟记录、区间授权、同音两次裁判未重拨、麦克风帧收发。')
}finally{http.closeAllConnections();http.close()}
