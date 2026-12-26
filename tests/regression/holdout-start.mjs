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

// 用最初那次回放做历史依据。冻结之后补录的同源关系只影响今后的首测资格。
async function source(sample){
 const links=await get('labels/by-sample/'+sample)
 assert.equal(links.length,1)
 assert.equal(links[0].version,2)
 return (await get('labels/'+links[0].annotation)).data
}
async function profile(doc,version,speaker){
 const saved=await post('labels/'+doc.id+'/profile',{version,quality:'clear',scene:'合成音轨',speaker})
 assert.equal(saved.version,version+1)
}
async function unchanged(){
 const [saved,answers]=await Promise.all([get('jobs/'+job),get('answers/batch/'+job)])
 assert.deepEqual(saved.cohort,report.cohort)
 assert.deepEqual(saved.rows,report.rows)
 assert.deepEqual(answers.cohort,report.cohort)
}
const code='补录'+seed,second=await makeInput(code)
const [played,candidate]=await Promise.all([source(input.samples[0]),source(second)])
assert.notEqual(played.track,candidate.track)
assert.equal(played.speaker,'')
assert.equal(report.cohort.unknownSpeakers,1)
assert.equal(report.status,'COMPLETED')
const oldTicket=await isolated(second)
await unchanged()
// 历史代号原样保留，跨版本关联需使用和提交时相同的 Unicode 规范化。
await profile(played,2,'\u00a0'+code+'\u00a0')
async function sharedWithHistory(){
 const {cohort}=await post('preflight',oldTicket.input)
 assert.equal(cohort.overlap,1)
 assert.equal(cohort.stamp,'')
 assert.equal(cohort.unknownSpeakers,0)
 await unchanged()
}
await sharedWithHistory()
await post('jobs',oldTicket,409)
await profile(played,3,'另一个代号'+seed)
await sharedWithHistory()
const alias=await makeInput('另一个代号'+seed)
assert.equal((await post('preflight',{...input,samples:[alias]})).cohort.overlap,1)

// 未回放的题补录独立代号后仍能首测，但不接受使用旧来源信息的提交。
const third=await makeInput(),unused=await source(third)
const request={...input,samples:[third]},before=await post('preflight',request)
assert.equal(before.cohort.unknownSpeakers,1)
assert.match(before.cohort.stamp,/^[a-f0-9]{64}$/)
await profile(unused,2,'独立'+seed)
const updated=await post('preflight',request)
assert.equal(updated.cohort.unknownSpeakers,0)
assert.equal(updated.cohort.overlap,0)
assert.match(updated.cohort.stamp,/^[a-f0-9]{64}$/)
assert.notEqual(updated.cohort.stamp,before.cohort.stamp)
await post('jobs',{...make(),input:request,signature:updated.signature,holdoutStamp:before.cohort.stamp},409)
assert.deepEqual((await post('preflight',request)).cohort,updated.cohort)
await unchanged()
console.log('通过留出签名、同组与同说话人并发、原号重试、回归题同源拦截、补录代号、旧签名失效及首次报告读回')
