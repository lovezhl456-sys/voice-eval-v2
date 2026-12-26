import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {seed,headers,url,get,post,register,complete} from '../support/instance.mjs'
import {timingPoint,trackForm} from '../support/label-fixture.mjs'

async function makeInput(speaker='',split='holdout'){
 const form=trackForm('仅首次使用 '+seed)
 form.set('split',split)
 form.set('quality','clear')
 form.set('scene','合成音轨')
 form.set('speaker',speaker)
 const id=(await post('labels/tracks',form)).ids[0]
 await post('labels/'+id,{index:0,version:1,item:timingPoint,action:'WAIT',untilMs:1300})
 const [choice]=await post('labels/batch-cases/preview',{purpose:'timing',entries:[{id,version:2}],requireReply:true})
 const [made]=await post('labels/batch-cases',[{id,data:{request:choice.request,signature:choice.preview.signature}}])
 assert.ok(made.sample)
 return made.sample
}
const targets=[(await register('ECHO','留出首测')).id]
const incomplete=trackForm('缺少分组条件 '+seed)
incomplete.set('speaker','同源'+seed)
await post('labels/tracks',incomplete,400)
const input={samples:[await makeInput()],targets,title:'并发留出 '+seed,mode:'DIRECT',repeats:1}
const plan=await post('preflight',input)
assert.equal(plan.cohort.fresh,1)
assert.match(plan.cohort.stamp,/^[a-f0-9]{64}$/)
const make=()=>({input,signature:plan.signature,requestId:randomUUID(),authorized:true,budget:0,holdoutStamp:plan.cohort.stamp})
await post('jobs',{...make(),holdoutStamp:'changed'},409)
const race=tickets=>Promise.all(tickets.map(async cmd=>{
 const res=await fetch(url+'api/jobs',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(cmd)})
 return {cmd,status:res.status,body:await res.json()}
}))
const both=await race([make(),make()])
assert.deepEqual(both.map(r=>r.status).sort(),[202,409])
const win=both.find(r=>r.status===202),job=win.body.jobId
assert.equal((await post('jobs',win.cmd,202)).jobId,job)
const report=await complete(job)
assert.equal(report.cohort.protectedRun,true)
assert.equal(report.cohort.fresh,1)
assert.equal(report.cohort.stamp,'')
assert.equal((await get('answers/batch/'+job)).cohort.protectedRun,true)
const next=await post('preflight',input)
assert.equal(next.cohort.seen,1)
assert.equal(next.cohort.stamp,'')
const regular=make()
delete regular.holdoutStamp
const later=await complete((await post('jobs',regular,202)).jobId)
assert.equal(later.cohort.seen,1)
assert.equal(later.cohort.protectedRun,false)
assert.deepEqual((await get('jobs/'+job)).cohort,report.cohort)
// 同一代号、不同音轨必须在同批和并发提交两个场景中归为同源。
const first=await makeInput('Ｄ'+seed),other=await makeInput('d'+seed)
const combined=await post('preflight',{...input,samples:[first,other]})
assert.equal(combined.cohort.overlap,2)
assert.equal(combined.cohort.stamp,'')
async function isolated(sample){
 const target={...input,samples:[sample]},checked=await post('preflight',target)
 assert.ok(checked.cohort.stamp)
 return {...make(),input:target,signature:checked.signature,holdoutStamp:checked.cohort.stamp}
}
const separate=await race(await Promise.all([isolated(first),isolated(other)]))
assert.deepEqual(separate.map(r=>r.status).sort(),[202,409])
await complete(separate.find(r=>r.status===202).body.jobId)
const blocked=(await post('preflight',separate.find(r=>r.status===409).cmd.input)).cohort
assert.equal(blocked.overlap,1)
assert.equal(blocked.stamp,'')
assert.equal(blocked.unknownSpeakers,0)
const regularInput={...input,samples:[await makeInput('a'+seed,'evaluation')]}
const ordinary=await post('preflight',regularInput)
assert.ok(!ordinary.cohort)
const previous=await post('jobs',{...regular,input:regularInput,signature:ordinary.signature,requestId:randomUUID()},202)
await complete(previous.jobId)
const related=await post('preflight',{...input,samples:[await makeInput('a'+seed)]})
assert.equal(related.cohort.overlap,1)
assert.equal(related.cohort.stamp,'')
console.log('通过留出签名、同组与同说话人并发、原号重试、回归题同源拦截及首测读回')
