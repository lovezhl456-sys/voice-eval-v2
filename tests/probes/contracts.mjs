import {read,write,seed,target,order,clip,lock,fields,submit,finish,track,confirm,get} from './fixture.mjs'
import {createPlan,command,spec,iso,times} from './schedule-tools.mjs'
import {endpoint,hash} from './endpoint.mjs'
import tone from '../support/tone.cjs'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'

const x=await endpoint('名单 '+seed),y=await endpoint('名单 '+seed)
const notes={},ids=[]
const count=()=>x.calls.length+y.calls.length
const display=(key,record)=>{notes[key]=record;console.log(key,JSON.stringify(record).slice(0,270))}
try{
 const original=(await get('bootstrap')).phone
 const a=await target(x,'9003'),b=await target(x,'9004'),c=await target(y,'9003')
 const u=await write('targets/parse',{uri:a.uri})
 assert.equal(u.ip,a.ip);assert.equal(u.extension,a.extension);assert.equal(u.port,a.port)
 const bare=await target(y,'')
 assert.equal(bare.uri,'sip:127.0.0.1:'+y.port)
 assert.equal((await write('targets/parse',{uri:bare.uri})).extension,'')
 const invalid=[]
 for(const change of [{ip:'0.0.0.0'},{ip:'230.1.1.1'},{ip:'localhost'},{port:0},{port:65536},{port:55.23},{extension:'8@1'},{uri:a.uri+';lr'}])
  invalid.push((await write('targets',{...fields(x),...change},400)).message)
 display('地址格式',{u,bare,invalid,outgoing:count()})
 const {sample}=await import('../support/instance.mjs')
 const existing=await sample(tone(.24))
 const permit={sampleId:existing.id,index:0,text:'普通上传录音',rights:true}
 await write('clips/import',{...permit,rights:false},400)
 await write('clips/import',{...permit,index:3},400)
 const reused=await write('clips/import',permit)
 assert.equal(reused.originalHash,existing.spec.clips[0])
 assert.equal(reused.samples,8000)
 console.log('已有素材经用途确认读回',existing.id,reused.originalHash)
 const wav=tone().subarray(0,44+7999*2)
 wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40)
 const part=await clip('录音未整帧 '+seed,wav)
 assert.equal(part.padding,1);assert.equal(part.samples,7999)
 const draft={baseRevision:0,title:'权限与版本 '+seed,observation:'起声',steps:[{clipId:part.id,text:part.text,gapMs:0}],tailMs:20}
 for(const gapMs of [-20,101,22.4])await write('flows/preview',{...draft,steps:[{...draft.steps[0],gapMs}]},400)
 await write('flows/preview',{...draft,tailMs:101},400)
 await write('flows/preview',{...draft,steps:[{...draft.steps[0],text:'已改内容'}]},400)
 const {digest}=await write('flows/preview',draft)
 await write('flows/publish',{draft,digest,listened:false},400)
 await write('flows/publish',{draft:{...draft,tailMs:40},digest,listened:true},400)
 const saved=await write('flows/drafts',{draft:{...draft,steps:[{gapMs:20,text:'缺少音频'}]},revision:0})
 await write('flows/drafts',{...saved,revision:0},409)
 const v=await lock(draft)
 assert.equal(v.manifest.frames,26)
 const expected=Buffer.concat([wav.subarray(44),Buffer.alloc(642)])
 assert.equal(v.manifest.pcmHash,hash(expected))
 const next={...draft,flowId:v.id,baseRevision:1,tailMs:120}
 const v2=await lock(next)
 const retry=await write('flows/preview',next)
 await write('flows/publish',{draft:next,digest:retry.digest,listened:true},409)
 assert.equal((await read('flows/'+v.id+'/revisions/1')).manifest.pcmHash,v.manifest.pcmHash)
 display('编译与修订',{part,first:v,second:v2})
 for(const extra of [{protocol:'SIP_TLS'},{protocol:'DIRECT'},{codec:'OPUS'},{enabled:false},{mediaIp:'192.0.2.88'}]){
  const off=await target(y,'12',extra)
  const res=await write('preflight',await order(off,v),400)
  console.log('能力拦截',res.message)
 }
 assert.equal(count(),0)
 async function run(t,flow=v,extra={}){
  const q=await submit(await order(t,flow,extra))
  const data=await finish(q)
  assert.equal(data.call.uri,t.uri)
  ids.push(data.call.id);return data
 }
 const first=await run(a),other=await run(b),third=await run(c)
 assert.equal(first.report.timing.payloadHash,third.report.timing.payloadHash)
 y.state.mode='reject'
 assert.equal((await run(bare)).call.result,'REJECTED')
 y.state.mode='normal'
 display('两端口两分机',{observed:[...x.calls,...y.calls].map(v=>[v.name,v.uri,v.call,v.at.length]),ids:[...ids]})
 const replay=await run(a,v,{sourceCallId:first.call.id})
 assert.notEqual(replay.call.id,first.call.id);assert.equal(replay.call.sourceId,first.call.id)
 assert.deepEqual((await track(replay.call.id,'CALLER')).subarray(44),expected)
 const prepared=await confirm(await order(a,v))
 const plan=(await createPlan(await spec(a,v,{rule:times(Date.now(),{startDate:iso(Date.now()+86400000)})}))).plan
 await command(plan,'enable')
 const queued=await submit({...await order(a,v),kind:'AT',dueMs:Date.now()+12000})
 const edit=await write('targets/'+a.id+'/revisions',{...fields(y,'1000'),baseRevision:1,name:'已变更 '+seed,enabled:false})
 await write('targets/'+a.id+'/revisions',{...fields(y),baseRevision:1},409)
 await write('requests',prepared,409)
 const blocked=await read('requests/'+queued.requestId)
 assert.equal(blocked.state,'BLOCKED')
 assert.equal((await read('plans')).find(r=>r.plan.id===plan.id).plan.state,'REVIEW')
 assert.equal((await read('calls/'+first.call.id)).binding.route.target.uri,a.uri)
 const changed=await order(c,v,{sourceCallId:first.call.id})
 const pre=await write('preflight',changed)
 assert.ok(pre.changes.some(x=>x.includes(c.uri)))
 display('新旧地址与复测',{prior:a,edit,changes:pre.changes,blocked})
 const query=new URLSearchParams({ip:a.ip,ext:a.extension,port:a.port,uri:a.uri,targetId:a.id,q:a.name,kind:'NOW',
  from:first.call.startedMs,until:Date.now()+5000,flowId:v.id,flowRevision:1,delivery:'COMPLETE',recording:'READY',codec:'PCMA'})
 assert.equal((await read('calls?'+query)).totals.total,2)
 assert.deepEqual((await read('calls?requestId='+first.call.requestId)).rows.map(r=>r.id),[first.call.id])
 const q='calls?flowId='+v.id+'&flowRevision=1&limit=2'
 const p1=await read(q)
 const add=await run(c,v,{sourceCallId:first.call.id})
 assert.equal(add.call.sourceId,first.call.id)
 const seen=p1.rows.map(v=>v.id)
 for(let cursor=p1.next;cursor;){
  const page=await read(q+'&upper='+p1.upper+'&cursor='+cursor)
  assert.ok(page.newer)
  seen.push(...page.rows.map(v=>v.id))
  cursor=page.next
 }
 assert.deepEqual(seen,ids.slice(0,-1).reverse())
 const anchor=await read(q+'&locate='+seen.at(-1))
 assert.ok(anchor.rows.some(r=>r.id===seen.at(-1)))
 assert.ok(anchor.offset>0&&anchor.previous)
 const before=await read(q+'&upper='+anchor.upper+'&cursor='+anchor.previous)
 assert.deepEqual(before.rows.map(v=>v.id),ids.toReversed().slice(anchor.offset-2,anchor.offset))
 const after=await read(q+'&upper='+anchor.upper+'&cursor='+before.next)
 assert.deepEqual(after.rows.map(v=>v.id),anchor.rows.map(v=>v.id))
 display('刷新锚点',{anchor:anchor.rows.map(v=>v.id),offset:anchor.offset,prior:before.rows.map(v=>v.id)})
 const exports=await read('calls/export?flowId='+v.id)
 assert.equal(exports.totals.total,ids.length)
 assert.ok(!JSON.stringify(exports).includes('127.0.0.1'))
 display('历史游标',{query:String(query),first:p1,seen,after:ids.at(-1),exports})
 const used=count()
 await write('calls/'+first.call.id+'/rebuild',{})
 assert.equal(count(),used)
 assert.deepEqual((await get('bootstrap')).phone,original)
 assert.equal(x.calls.length,3)
 console.log('通过 规范化、无副作用、修订冲突、素材尾部、确认摘要、地址撤销、历史查询、翻页与下载。')
}finally{
 if(process.env.PROBE_CONTRACTS)writeFileSync(process.env.PROBE_CONTRACTS,JSON.stringify(notes,null,1))
 x.close();y.close()
}
