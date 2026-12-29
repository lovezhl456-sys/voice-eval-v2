import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {get,post,waitFor,url,headers} from '../support/instance.mjs'
import {add,three,query,finish,run,detail,pair,freeze,access,launch,source} from './fixtures.mjs'

const command=promisify(execFile)
async function program(args,code){
 let result
 try{result=await command(process.execPath,['deploy/media-regression.mjs',...args],{timeout:30000});result.code=0}
 catch(e){result=e}
 assert.equal(result.code,code,result.stderr)
 return JSON.parse(result.stdout)
}
const expect={frame:0,action:'WRITE',field:'pending',min:0,max:0}
const scene=three(false)
const select=(id,baseline=null,criteria=[])=>({scene:id,baseline,failure:'',expect:criteria})
const first=await add(scene,'回归原例')
const edit={scene,title:'新版本',requestId:randomUUID(),parent:first.id,revise:true}
const revision=await Promise.all([post('media/scenes',edit),post('media/scenes',edit)])
assert.equal(revision[0].id,revision[1].id)
assert.equal(revision[0].revision,2)
await post('media/scenes',{...edit,requestId:randomUUID()},409)
assert.equal((await get('media/scenes/'+first.id)).entry.latest,false)
const reduced=await run([first.id],{capacity:4})
assert.equal(reduced.rows[0].outcome,'MISSING')
const ev=await detail(reduced.rows[0].id)
assert.deepEqual([ev.summary.omittedFrom,ev.summary.omittedThrough,ev.summary.frames],[5,12,3])
assert.equal((await access(reduced.rows[0].id)).scope,'LISTEN')
const [good]=(await run([first.id])).rows
const a=select(first.id,good.id,[expect])
const b=select(first.id,null,[{...expect,min:1,max:1}])
const c=select(first.id)
const d=select(first.id,null,[{...expect,frame:47}])
const suite=await freeze([a,b,c,d,a])
const patch={parent:suite.id,revise:true,cases:[a],title:'并发修改'}
const changes=await Promise.all([1,2].map(n=>fetch(url+'api/media/suites',{headers:{...headers,'Content-Type':'application/json'},method:'POST',
 body:JSON.stringify({...patch,title:patch.title+n,requestId:randomUUID()})})))
assert.deepEqual(changes.map(r=>r.status).sort(),[200,409])
assert.deepEqual((await get('media/suites/'+suite.id)).body.cases.map(item=>item.choice),[a,b,c,d,a])
const condition=await program(['--suite',suite.id,'--select','1,2,3,4'],1)
assert.deepEqual(condition.counts,{PASSED:1,NEW_FAILURE:1,MISSING:2,NOT_TESTED:1})
assert.equal(condition.independentInputs,1)
assert.equal(condition.executions,4)
assert.equal(condition.rows[1].first.field,'WRITE/pending')
const retried=await program(['--previous',condition.job.id,'--policy','FAILED'],1)
assert.deepEqual(retried.counts,{SKIPPED:4,PERSISTENT:1})
assert.equal(retried.executions,1)
const incomplete=await program(['--previous',condition.job.id,'--policy','RECHECK'],2)
assert.deepEqual(incomplete.counts,{SKIPPED:3,MISSING:2})
assert.equal(incomplete.executions,2)
assert.equal(retried.rows[0].fingerprint,null)
assert.deepEqual((await program(['--job',condition.job.id],1)).rows,condition.rows)
const changed=await add({...scene,rules:'audio-9.1'})
const other=await add(three(true))
const alternate=(await run([changed.id,other.id])).rows
assert.equal(alternate[0].input,good.input)
assert.ok((await pair(good.id,alternate[0].id)).reasons.includes('规则版本不同'))
assert.equal((await pair(good.id,alternate[1].id)).relation,'VARIANT')
for(const item of [select(changed.id,good.id),select(other.id,good.id),select(first.id,reduced.rows[0].id)]){
 await post('media/suites',{requestId:randomUUID(),title:'不应被冻结',revise:false,parent:null,cases:[item]},400)
}
const stable=await freeze([a])
const ok=await program(['--suite',stable.id],0)
assert.deepEqual(ok.counts,{PASSED:1})
const tape={left:good.id,right:alternate[1].id,requestId:randomUUID()}
const pin=await post('media/comparisons',tape)
assert.deepEqual(await post('media/comparisons',tape),pin)
await post('media/comparisons',{...tape,right:alternate[0].id},409)
const long=await add(source('FISH',180))
const running=await launch([long.id,first.id],{mode:'LOOP'})
await waitFor('media/jobs/'+running.id,j=>j.job.state==='RUNNING',40)
const next=await launch([other.id])
assert.equal((await get('media/jobs/'+next.id)).job.state,'QUEUED')
const cancelled=await post('media/jobs/'+next.id+'/stop',{})
assert.equal(cancelled.state,'CANCELLED')
await post('media/jobs/'+running.id+'/stop',{})
const ended=await finish(running.id)
assert.equal(ended.job.state,'CANCELLED')
assert.equal(ended.rows[1].outcome,'CANCELLED')
assert.equal(ended.rows[0].summary,null)
assert.equal(ended.executions,1)
assert.ok(ended.rows[0].started)
assert.equal(ended.rows[1].started,null)
assert.equal((await finish(next.id)).executions,0)
const restored=await program(['--previous',next.id,'--policy','RESUME'],0)
assert.equal(restored.executions,1)
assert.deepEqual(restored.counts,{PASSED:1})
assert.equal(restored.rows[0].summary.total.written,960)
console.log('PASS G01–G03',JSON.stringify({revision:revision[0].id,concurrent:[200,409],condition:condition.counts,retried:retried.counts,
 missing:incomplete.counts,interrupted:ended.counts,restored:restored.counts,history:condition.job.id,prior:next.id}))
const timed=await add(source('STREAM',26),'原始时钟')
const [live]=(await run([timed.id],{mode:'LOOP'})).rows
const conditions=[{frame:0,action:'FINAL',field:'written',min:1280,max:1280}]
const selected=select(timed.id,live.id,conditions)
const actual=await freeze([selected],'相同输入，真实时钟检查指定量')
const measured=await program(['--suite',actual.id,'--mode','LOOP'],0)
assert.equal(measured.rows[0].comparison.verdict,'MEASURED')
assert.ok(Number.isFinite(measured.rows[0].comparison.lagDeltaMs))
const mixedClock=await program(['--suite',actual.id,'--mode','VIRTUAL'],2)
assert.deepEqual(mixedClock.counts,{INCOMPARABLE:1})
assert.equal(mixedClock.rows[0].comparison.lagDeltaMs,null)
console.log('PASS 真实时钟声明范围和跨时钟不可比',measured.rows[0].comparison.lagDeltaMs)
