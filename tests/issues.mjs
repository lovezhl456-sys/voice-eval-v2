// 只用隔离实例和测试进程的回环回答。固定样本保留两遍，查询、追加、读回不增加外部请求。
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {sample,register,packet,complete,post,seed} from './support/instance.mjs'
import tone from './support/tone.cjs'
import {expand,candidates,pageSteps} from '../frontend/src/trends/issues/data.js'

let calls=0
const loopback=createServer((req,res)=>{
 req.resume()
 if(req.url==='/tts'){res.setHeader('Content-Type','audio/wav');res.end(tone());return}
 if(req.url==='/asr')calls++
 res.setHeader('Content-Type','application/json')
 res.end(JSON.stringify({text:req.url==='/ok'?seed:'回答不符'}))
})
await new Promise(done=>loopback.listen(0,'127.0.0.1',done))
try{
 const base='http://127.0.0.1:'+loopback.address().port
 const recording=await sample()
 const targets=[]
 for(const revision of ['wrong','ok','again']){
  targets.push(await register('CASCADE','问题追踪 '+revision,{model:'test',voice:'test',asr:base+'/asr',
   answer:base+'/'+revision,tts:base+'/tts',reserve:.01}))
 }
 const fixed=async (i,extra={})=>{
  const input={title:'问题追踪 '+seed+' · '+i,mode:'DIRECT',samples:[recording.id],targets:[targets[i].id],repeats:2,...extra}
  return complete((await post('jobs',await packet(input),202)).jobId)
 }
 const first=await fixed(0),a=first.rows[0].a.id,b=first.rows[1].a.id
 const lines=[{job:first.id,slot:'A'}]
 const query=()=>post('issues/query',{lines})
 const card=async id=>(await query()).cards.find(c=>c.id===id)
 const append=(body,status)=>post('issues/events',body,status)
 const open={requestId:randomUUID(),action:'OPEN',version:0,run:a,symptom:'WRONG',turn:1,ms:1,
  title:'回答对象不符',note:'首轮复听'}
 const before=calls
 const original=await query()
 assert.equal(original.originals,2)
 const partial=await post('issues/query',{runs:[b,b],lines})
 assert.deepEqual(partial.runs.map(r=>r.id),[b])
 assert.equal((await post('issues/query',{runs:[]})).runs.length,0)
 await post('issues/query',{runs:['x'.repeat(100)]},400)
 const wide=Array.from({length:2100},()=>randomUUID())
 const chunked=await post('issues/query',{runs:[b,...wide,a],lines})
 assert.deepEqual(chunked.runs,original.runs)
 assert.equal(original.affected,2)
 assert.equal(original.groups.find(g=>g.symptom==='WRONG').affected,1)
 assert.equal(original.groups.find(g=>g.symptom==='WRONG').judged,1)
 assert.doesNotMatch(JSON.stringify(original),/"(transcript|heard|answer|instruction|expected|caller|assistant|mixed|config)"\s*:/)
 assert.equal((await append(open)).duplicate,false)
 assert.equal((await append(open)).duplicate,true)
 await append({...open,note:'请求不能覆盖旧意见'},409)
 await append({...open,requestId:randomUUID(),ms:9999999},400)
 const c=await card(open.requestId)
 assert.equal(c.links[0].ms,1)
 const operation=(action,run,version,extra={})=>({requestId:randomUUID(),action,issue:c.id,version,run,turn:1,note:'确认一次',...extra})
 const concurrent=await Promise.allSettled([append(operation('HANDLE',a,c.version)),append(operation('HANDLE',a,c.version))])
 assert.equal(concurrent.filter(v=>v.status==='fulfilled').length,1)
 assert.match(concurrent.find(v=>v.status==='rejected').reason.message,/409|记录已变化/)
 let current=await card(c.id)
 assert.equal(current.state,'待验证')
 await append(operation('LINK',b,current.version))
 current=await card(c.id)
 assert.equal(current.links.length,2)
 const split=operation('SPLIT',b,current.version,{title:'同题第二遍'})
 await append(split)
 const second=await card(split.requestId)
 current=await card(c.id)
 assert.equal(current.links.length,1)
 assert.equal(second.links[0].run,b)
 await append(operation('VERIFY',b,current.version,{source:a}),400)
 assert.equal(calls,before)
 const good=await fixed(1,{basis:first.id,basisSlot:'A'})
 lines.push({job:good.id,slot:'B'})
 const verified=good.rows[0].b.id
 await append(operation('VERIFY',good.rows[1].b.id,current.version,{source:a}),400)
 await append(operation('VERIFY',good.rows[0].a.id,current.version,{source:a}),400)
 await append(operation('VERIFY',verified,current.version,{source:a}))
 const checked=await card(c.id)
 assert.equal(checked.state,'已验证')
 assert.equal(checked.checks[a],verified)
 const failed=await fixed(2)
 lines.push({job:failed.id,slot:'A'})
 const size=calls
 const again=await query()
 assert.equal(again.originals,6)
 const compact=await post('issues/query',{lines,compact:true})
 assert.ok(JSON.stringify(compact).length<JSON.stringify(again).length)
 assert.ok(compact.runs.every(r=>typeof r.input==='number'))
 const unpacked=expand(compact)
 const meta=({topic,profile,input,...r})=>r
 assert.deepEqual(unpacked.runs.map(meta),again.runs.map(meta))
 assert.deepEqual(unpacked.groups,again.groups)
 assert.deepEqual(unpacked.relapses,again.relapses)
 assert.deepEqual(candidates(unpacked.byId.get(a),current,unpacked).map(r=>r.id),[verified])
 assert.deepEqual(candidates(unpacked.byId.get(a),checked,unpacked),[])
 const many=Array.from({length:60000},(_,i)=>i)
 assert.deepEqual(pageSteps(many,0).rows,many.slice(-60).reverse())
 assert.deepEqual(pageSteps(many,999).rows,many.slice(0,60).reverse())
 assert.equal(again.relapses[c.id][a],failed.rows[0].a.id)
 assert.equal(again.groups.find(g=>g.symptom==='WRONG').steps.filter(v=>v.state==='复发').length,2)
 assert.deepEqual((await query()).groups,again.groups)
 await append(operation('MERGE',a,checked.version,{other:second.id,otherVersion:second.version}))
 assert.equal((await card(c.id)).merged,second.id)
 assert.equal((await card(second.id)).links.length,2)
 assert.equal(calls,size)
 console.log('跨批问题追踪通过。同题两遍、沿用基线、并发版本、重复请求、拆合、验证与复发，查询和处置零新增调用。')
}finally{
 loopback.closeAllConnections()
 await new Promise(resolve=>loopback.close(resolve))
}
