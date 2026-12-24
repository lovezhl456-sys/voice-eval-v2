import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {post,get,register,packet,complete,sample,waitFor,seed} from './support/instance.mjs'
import tone from './support/tone.cjs'

// 测试程序持有首通响应，确定暂停请求到达时正在执行，避免用固定延时猜测。
let calls=0,release
const started=new Promise(resolve=>{release=resolve})
const http=createServer((req,res)=>{
 req.resume()
 calls++
 const answer=()=>{res.setHeader('Content-Type','audio/wav');res.end(tone())}
 if(calls===1)release(answer)
 else answer()
})
await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve))
try{
 const target=await register('WAV','对比 '+seed,{answer:'http://127.0.0.1:'+http.address().port+'/reply',reserve:.03})
 const item=await sample()
 const draft={mode:'DIRECT',samples:[item.id],targets:[target.id],repeats:3,title:'三遍 '+seed}
 const launch=async input=>(await post('jobs',await packet(input),202)).jobId
 const recipe=await post('recipes',{name:'外发设置 '+seed,input:draft})
 const itemPlan=await get('recipes/'+recipe.id)
 assert.doesNotMatch(JSON.stringify(itemPlan),/127\.0\.0\.1|authorized|config|budget|signature|requestId/)
 assert.equal(calls,0)
 await post('recipes/'+recipe.id+'/state',{archived:true})
 await post('recipes/'+recipe.id+'/state',{archived:true},409)
 assert.ok(!(await get('recipes')).some(x=>x.id===recipe.id))
 assert.ok((await get('recipes?archived=true')).some(x=>x.id===recipe.id))
 await post('recipes/'+recipe.id+'/state',{archived:false})
 const job=await launch(draft),path='jobs/'+job
 let timer
 const respond=await Promise.race([started,new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error('首通未开始')),12000)})])
 clearTimeout(timer)
 assert.equal((await post(path+'/pause',{})).status,'PAUSING')
 respond()
 const paused=await waitFor(path,s=>s.status==='PAUSED',70)
 assert.equal(paused.finished,1);assert.equal(calls,1)
 assert.equal(paused.rows[0].a.status,'DONE')
 const second=await launch({...draft,title:'排队 '+seed})
 // 若工作线程已领取，先让当前通完成再暂停剩余计划。
 await post('jobs/'+second+'/pause',{})
 await waitFor('jobs/'+second,j=>j.status==='PAUSED',70)
 const other=await get('jobs/'+second)
 await post('jobs/'+second+'/cancel',{})
 const cancelled=await complete(second)
 assert.equal(cancelled.status,'CANCELLED')
 assert.match(cancelled.notice,/已停止/)
 assert.doesNotMatch(cancelled.notice,/暂停/)
 assert.equal(cancelled.missing.length,3-other.finished)
 const blocked=await get('tasks?state=PAUSED&q='+encodeURIComponent(seed))
 assert.equal(blocked.length,1)
 assert.equal(blocked[0].id,job)
 assert.equal((await get('tasks?q='+encodeURIComponent(target.revision))).some(j=>j.id===job),true)
 assert.equal((await get('tasks?q='+job)).length,1)
 assert.equal((await get('activity?job='+job)).current.status,'PAUSED')
 const rest=await post(path+'/remaining',{})
 assert.equal(rest.remaining,2);assert.equal(rest.estimate,.06)
 await post(path+'/resume',{revision:'过期',authorized:true},409)
 await post(path+'/resume',{revision:rest.revision,authorized:false},400)
 await post(path+'/resume',{revision:rest.revision,authorized:true})
 await post(path+'/resume',{revision:rest.revision,authorized:true},400)
 const done=await complete(job)
 assert.equal(done.finished,3);assert.equal(done.status,'COMPLETED')
 assert.equal(done.rows[0].a.id,paused.rows[0].a.id)
 assert.equal(calls,3+other.finished)
 await post(path+'/pause',{},400)
 console.log('通过：通话边界暂停、排队和停止、按版本或编号搜索、重核剩余费用、过期与重复继续被拒，三遍只执行三通。')

 const echo=await register('ECHO','新候选')
 const subset={...draft,targets:[echo.id],title:'只复测第二遍',basis:job,basisSlot:'A',selection:{job,runs:[done.rows[1].a.id]}}
 await post('recipes',{name:'不允许保存局部复测',input:subset},400)
 const child=await launch(subset),after=await complete(child)
 assert.equal(after.rows.length,1)
 assert.equal(after.rows[0].round,2)
 const continued=await post('preflight',{...subset,basis:child,basisSlot:'B',selection:null})
 assert.equal(continued.steps.length,1);assert.equal(continued.steps[0].round,2)
 const lines=[{job,slot:'A'},{job:child,slot:'B'}]
 const union=await post('compare',{lines})
 assert.equal(union.rows.length,3);assert.equal(union.columns[1].missing,2)
 const gate={...union.gate,assessment:'TIMING',minInputs:1,latencyDeltaMs:10000}
 const request={lines,range:'FOLLOWUP',gate}
 const linked=await post('compare',request)
 assert.equal(linked.rows.length,1);assert.equal(linked.rows[0].round,2)
 assert.equal(linked.excluded,2);assert.equal(linked.columns[1].missing,0)
 assert.equal(linked.columns[1].decision,'复测范围时序通过')
 await post('compare',{...request,lines:lines.slice().reverse()},400)
 await post('decisions',{title:seed,request:{...request,range:'ALL'},revision:linked.revision},409)
 const saved=await post('decisions',{title:seed,request,revision:linked.revision})
 assert.equal((await get('decisions/'+saved.id)).excluded,2)
 assert.equal(calls,3+other.finished)
 const demo=await complete((await post('demo',{requestId:randomUUID(),basis:''},202)).jobId)
 const repair=await complete((await post('demo',{requestId:randomUUID(),basis:demo.id},202)).jobId)
 const demoLines=[{job:demo.id,slot:'B'},{job:repair.id,slot:'B'}]
 const diff=await post('compare',{lines:demoLines,range:'FOLLOWUP'})
 assert.equal(diff.rows.length,4);assert.equal(diff.excluded,20);assert.equal(diff.columns[1].fixed,4)
 assert.equal(diff.columns[1].decision,'仅观察')
 console.log('通过：只复测第 2 遍、继续以局部结果为基线不扩量、局部结论与完整缺测分开、4 项修复不计为 24 题全通过。')
}finally{
 http.closeAllConnections();http.close()
}
