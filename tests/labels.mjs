import {get,post,seed,waitFor,register,packet,complete} from './support/instance.mjs'
import {trackForm,timingPoint} from './support/label-fixture.mjs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

const label='转用例核验 '+seed
await post('labels/tracks',trackForm(label,{duplicate:true}),400)
const id=(await post('labels/tracks',trackForm(label))).ids[0],entry='labels/'+id
const cmd={engine:'basic',entries:[{id,version:1}],requestId:randomUUID()}
const first=await post('labels/prelabel',cmd)
const key=first.tasks[id],history=entry+'/prelabel'
const done=task=>waitFor(history,list=>list.some(x=>x.id===task&&x.state==='COMPLETED'))
await done(key)
assert.deepEqual(first,await post('labels/prelabel',cmd))
assert.equal((await get(history)).length,1)
const d=(await get(entry)).data
assert.equal(d.version,2);assert.ok(d.other&&d.track!==d.other)
assert.equal(d.items.length,2)
assert.deepEqual(d.items,await get(history+'/'+key))
assert.ok(d.items.every(v=>v.machine&&v.status==='pending'&&v.overlapMs>0))
assert.equal(d.items[0].pauses[0].start,500)
assert.ok((await get('tasks?scope=LABEL')).some(x=>x.annotation===id&&x.done===2))
const userAction={version:2,index:0,item:timingPoint,action:'WAIT',untilMs:1300}
const template={version:2,index:0,fromMs:0,toMs:1800,title:label,expected:'',instruction:''}
const make=entry+'/cases',preview=make+'/preview'
await post(preview,template,400)
await post(entry,{...userAction,untilMs:490},400)
await post(entry,{...userAction,action:''},400)
await post(entry,userAction)
await post(entry,userAction,409)
const request={...template,version:3}
await post(preview,{...request,toMs:1300},400)
await post(preview,{...request,expected:'不得当作参考答案'},400)
const p=await post(preview,request)
assert.equal(p.action,'WAIT');assert.equal(p.startMs,500);assert.equal(p.endMs,1300)
assert.equal(p.waitMode,'auto')
for(const r of [{waitMode:'bad'},{waitMode:'confirmed'},{waitMode:'pause',resumeEndMs:1560},
 {waitMode:'confirmed',resumeEndMs:1320},{waitMode:'confirmed',resumeEndMs:1820},{resumeEndMs:1640}])
 await post(preview,{...request,...r},400)
const fixed={...request,waitMode:'confirmed',resumeEndMs:1680}
const freeze=await post(preview,fixed)
assert.equal(freeze.resumeEndMs,1680)
assert.notEqual(freeze.signature,p.signature)
await post(make,{request:fixed,signature:p.signature},409)
assert.equal(p.clip,d.track)
const payload={request,signature:p.signature}
await post(make,{...payload,request:{...request,title:'条件已变'}},409)
const result=await post(make,payload)
assert.equal(result.sample.spec.clips.length,1)
assert.equal(result.sample.spec.clips[0],d.track)
assert.equal(result.sample.source,'USER')
assert.equal(result.sample.spec.expected,'')
assert.ok(!result.sample.spec.rule.includes(timingPoint.notes))
assert.equal((await post(make,payload)).sample.id,result.sample.id)
assert.equal((await get(make)).length,1)
assert.equal((await get('labels/by-sample/'+result.sample.id))[0].version,3)
await post(entry+'/export?version=3',{},400)
const copy=(await post('labels/prelabel',{...cmd,entries:[{id,version:3}],requestId:randomUUID()})).tasks[id]
await done(copy)
let current=(await get(entry)).data
assert.equal(current.version,3);assert.equal(current.items[0].status,'timing')
assert.equal((await get(history)).find(x=>x.id===copy).outputVersion,null)
assert.equal((await get(entry+'?version=2')).data.items[0].status,'pending')
await post(entry+'/boundary',{version:3,operation:'split',index:0,atMs:1200},400)
await post(entry+'/boundary',{version:3,operation:'split',index:0,atMs:240})
assert.equal((await get(entry)).data.items.length,3)
await post(make,payload,409)
await post(entry+'/boundary',{version:4,operation:'merge',index:0,atMs:0})
assert.equal((await get(entry)).data.items.length,2)
assert.equal((await get(entry)).data.items[0].status,'pending')
const train=(await post('labels/tracks',trackForm(label+'训练',{train:true}))).ids[0]
await post('labels/'+train,{...userAction,version:1})
await post('labels/'+train+'/cases/preview',template,400)
await post('labels/'+train+'/export?version=2',{},400)
// 完整审核并不等于已确认助手动作。旧标签不可推定为接话用例。
const manual=(await post('labels/tracks',trackForm(label+'完整审核'))).ids[0]
const reviewed={...timingPoint,text:'好',tail:'complete',words:[{word:'好',start:40,end:380}],status:'approved'}
const change={index:0,version:1,item:reviewed}
await post('labels/'+manual,change)
await post('labels/'+manual+'/cases/preview',template,400)
await post('labels/'+manual,{...change,version:2,action:'REPLY'})
const reply=await post('labels/'+manual+'/cases/preview',{...request,expected:'请继续'})
assert.equal(reply.action,'REPLY');assert.equal(reply.startMs,500)
await post('labels',{name:label,lang:'zh',split:'train',allowed:true,rights:'测试',assignee:'复核',samples:[result.sample.id]},400)
const silent=(await post('labels/tracks',trackForm(label+'空白',{silent:true}))).ids[0]
const silenceTask=await post('labels/prelabel',{...cmd,entries:[{id:silent,version:1}],requestId:randomUUID()})
const errors=await waitFor('labels/'+silent+'/prelabel',rows=>rows[0]?.state==='FAILED')
assert.match(errors[0].notice,/未检测到/)
assert.equal((await get('labels/'+silent)).data.version,1)
assert.equal((await get('labels/'+silent)).data.items.length,0)
assert.ok(silenceTask.tasks[silent])
// 实际回放有 800 ms 停顿，回声收到首个片段后会抢答，原判据必须在重开后依然生效。
const echo=await register('ECHO','标注回声')
const plan=await packet({title:label,mode:'DIRECT',targets:[echo.id],samples:[result.sample.id],repeats:1})
const ticket=await post('jobs',plan,202)
const report=await complete(ticket.jobId)
assert.equal(report.status,'COMPLETED')
const run=report.rows[0].a
assert.equal(run.result.verdict,'EARLY')
assert.ok(run.result.events.some(e=>e.type==='label.early'&&e.ms>=500&&e.ms<1300))
assert.ok(run.result.durationMs>=1800)
assert.equal((await get('jobs/'+ticket.jobId)).rows[0].a.result.verdict,'EARLY')
assert.ok((await get('labels/calls?q='+encodeURIComponent(label))).some(r=>r.id===run.id))
const settings={name:label,lang:'zh',split:'evaluation',assignee:'复核',allowed:false,rights:'测试',samples:[]}
const imported=(await post('labels/calls',{run:run.id,settings})).ids[0]
const call=(await get('labels/'+imported)).data
assert.equal(call.track,run.caller);assert.equal(call.other,run.assistant)
await post('labels/calls',{run:run.id,settings:{...settings,split:'train',allowed:true}},400)
console.log('通过：分轨、基础预标、版本与重跑保护、训练隔离、停顿转题、原声投递与区间抢答、通话转标注。')
