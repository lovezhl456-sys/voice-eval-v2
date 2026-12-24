// 只在独立验收实例执行，所有输入为生成的提示音，除本机模拟端外不连接模型。
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createServer as tcpServer} from 'node:net'
import {setTimeout as sleep} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'

const root=process.env.TEST_URL
assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9-]+\/$/.test(root),'TEST_URL 需为单独的本机验收实例')
const api=root+'api/', seed=randomUUID().slice(0,8)
const get=async path=>{
 const r=await fetch(api+path);assert.equal(r.status,200,path);return r.json()
}
const init=await get('bootstrap')
const token=init.csrf
const headers={'X-Voice-Token':token,Origin:new URL(root).origin}
async function post(path,data,status=200,extra={}) {
 const multipart=data instanceof FormData
 const h=multipart?headers:{...headers,'Content-Type':'application/json'}
 const response=await fetch(api+path,{method:'POST',headers:{...h,...extra},body:multipart?data:JSON.stringify(data)})
 const body=await response.json()
 assert.equal(response.status,status,path+' '+(body.message||response.status))
 return body
}
async function listen(s){
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve))
 return '127.0.0.1:'+s.address().port
}
import tone from './support/tone.cjs'
const wav=tone()
const upload=(mode='SINGLE',valid=true)=>{
 const body=new FormData()
 body.set('mode',mode);body.set('title','测试录音 '+seed);body.set('expected','正确'+seed);body.set('afterMs','100')
 for(let i=0;i<(mode==='SINGLE'?1:2);i++)body.append('files',new Blob([valid?wav:Buffer.alloc(90)]),'voice.wav')
 return body
}
const conf={silenceMs:200,interruptMs:80,threshold:160,latencyMs:0,reserve:0}
let serial=0
const register=(kind,cfg={},status=200)=>post('targets',{kind,name:'校验 '+seed,revision:'v'+(++serial),config:{...conf,...cfg}},status)
const done=async id=>{
 for(let i=0;i<160;i++){
  const r=await get('jobs/'+id)
  if(!['QUEUED','RUNNING','STOPPING'].includes(r.status))return r
  await sleep(250)
 }
 assert.fail('任务超时')
}
const plan=(samples,targets,extra={})=>({title:'测试任务 '+seed,samples:samples.map(s=>s.id),targets:targets.map(t=>t.id),repeats:1,mode:'DIRECT',...extra})
const pack=async input=>({input,signature:(await post('preflight',input)).signature,authorized:true,budget:10,requestId:randomUUID()})
const submit=async input=>(await post('jobs',await pack(input),202)).jobId

let spoken=[],received=[]
const http=createServer((req,res)=>{
 const chunks=[]
 req.on('data',data=>chunks.push(data))
 req.on('end',()=>{
  const input=Buffer.concat(chunks)
  received.push(req.url)
  res.statusCode=200
  if(req.url==='/fail'){res.statusCode=503;res.end('private error text');return}
  if(req.url==='/asr'){
   assert.equal(input.toString('ascii',0,4),'RIFF');res.end(JSON.stringify({text:'客户测试'}))
  }else if(req.url==='/answer'){
   const body=JSON.parse(input)
   spoken.push(body.messages)
   assert.ok(!input.toString().includes('"expected"'))
   res.end(JSON.stringify({text:'正确'+seed}))
  }else{res.setHeader('Content-Type','audio/wav');res.end(wav)}
 })
})
const tcp=tcpServer(s=>{
 let pending='',n=0
 const send=o=>s.write(JSON.stringify(o)+'\n')
 s.setEncoding('utf8')
 s.on('error',()=>{})
 s.on('data',part=>{
  pending+=part
  let e
  while((e=pending.indexOf('\n'))>=0){
   const msg=JSON.parse(pending.slice(0,e)); pending=pending.slice(e+1)
   if(msg.type==='open') {
    assert.equal(msg.protocol,'voice-eval/1')
    assert.equal(msg.rate,24000);assert.equal(msg.role_name,'native')
    send({type:'ready',version:msg.version,protocol:msg.protocol})
   }
   if(msg.type==='input.audio'){
    assert.equal(msg.index,n++)
    assert.equal(Buffer.from(msg.pcm,'base64').length,960)
    if(n===31) {
     send({type:'start',id:'a'})
     send({type:'text.delta',id:'a',text:'正确'+seed})
     send({type:'audio.delta',id:'a',pcm:wav.subarray(44).toString('base64')})
     send({type:'done',id:'a'})
    }
   }
  }
 })
})
try {
 const base='http://'+await listen(http)
 const streamAddr='tcp://'+await listen(tcp)
 await post('demo',{requestId:randomUUID()},403,{'X-Voice-Token':'bad'})
 await post('demo',{requestId:randomUUID()},403,{Origin:'http://localhost:22'})
 await post('samples',upload('SINGLE',false),400)
 const one=await post('samples',upload()), pair=await post('samples',upload('MULTI'))
 assert.equal(one.id,(await post('samples',upload())).id)
 const wave=await register('WAV',{answer:base+'/echo',reserve:0.3})
 const failed=await register('WAV',{answer:base+'/fail'})
 const speech=await register('CASCADE',{asr:base+'/asr',answer:base+'/answer',tts:base+'/tts'})
 const stream=await register('STREAM',{answer:streamAddr,model:'native'})
 const echo=await register('ECHO')
 await register('WAV',{answer:'http://somewhere.invalid/voice'},400)
 await post('preflight',plan([pair],[wave]),400)
 await post('preflight',plan([one,one],[echo]),400)
 const body=await pack(plan([one],[wave]))
 await post('jobs',{...body,budget:0.1},400)
 await post('jobs',{...body,authorized:false},400)
 await post('jobs',{...body,signature:'edited'},400)
 assert.deepEqual(received,[])
 const twins=await Promise.all([post('jobs',body,202),post('jobs',body,202)])
 assert.equal(twins[0].jobId,twins[1].jobId)
 const recorded=await done(twins[0].jobId)
 assert.equal(recorded.status,'COMPLETED')
 assert.deepEqual(received,['/echo'])
 const sound=recorded.rows[0].a.assistant
 assert.ok(sound)
 const range=await fetch(api+'audio/'+sound,{headers:{Range:'bytes=0-43'}})
 assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,44)
 const compare=await done(await submit(plan([one],[stream],{basis:recorded.id,basisSlot:'A'})))
 assert.equal(compare.rows[0].a.id,recorded.rows[0].a.id)
 assert.equal(compare.rows[0].b.result.matched,true)
 assert.equal(compare.timed,1)
 await post('preflight',plan([pair],[echo],{basis:recorded.id,basisSlot:'A'}),400)
 const five=await done(await submit(plan([one],[echo,stream,speech,wave,await register('ECHO',{latencyMs:140})])))
 assert.equal(five.total,5);assert.equal(five.finished,5)
 const fifth=await get('jobs/'+five.id+'?candidate=E')
 assert.equal(fifth.rows[0].b.slot,'E')
 assert.equal(fifth.rows[0].a.id,five.rows[0].a.id)
 spoken=[]
 const both=await done(await submit(plan([pair],[speech])))
 assert.equal(both.status,'COMPLETED')
 assert.equal(both.rows[0].a.result.matched,true)
 assert.equal(spoken.length,2)
 assert.equal(spoken[0].length,1);assert.equal(spoken[1].length,3)
 assert.equal(both.timed,2)
 const fail=await done(await submit(plan([one],[failed])))
 assert.equal(fail.status,'FAILED')
 assert.ok(!JSON.stringify(fail).includes('private error text'))
 const long=await submit(plan([one],[echo],{repeats:8}))
 const pending=await submit(plan([pair],[echo]))
 await post('jobs/'+pending+'/cancel',{})
 assert.equal((await done(pending)).status,'CANCELLED')
 await sleep(600);await post('jobs/'+long+'/cancel',{})
 assert.equal((await done(long)).status,'CANCELLED')
 const queue=await submit(plan([one],[echo],{mode:'PCMA'}))
 const final=await done(queue)
 assert.equal(final.rows[0].a.status,'DONE')
 assert.ok(final.rows[0].a.result.events.some(e=>e.type==='sip.bye'))
 await post('runs/'+final.rows[0].a.id+'/review',{verdict:'ISSUE',note:'测试复核'})
 assert.equal((await get('jobs/'+queue)).rows[0].a.review.note,'测试复核')
 console.log('通过：音频校验、授权、重复提交、WAV、流式接入、级联多轮、基线配对、失败脱敏、排队和运行中停止、PCMA、回听读回。')
}finally{
 http.closeAllConnections();http.close();tcp.close()
}
