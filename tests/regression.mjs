// 仅在隔离实例验证。从单版采集进入复用基线、双候选和重新采集。
import {post,get,register,sample,seed} from './support/instance.mjs'
import {save,start,submit,state,finish,plans,runs,result} from './support/regression.mjs'
import {strict as assert} from 'node:assert'

const a=await register('ECHO','第一版'),b=await register('ECHO','第二版'),c=await register('ECHO','第三版')
const one=await sample()
const settings={name:'售后 '+seed,mode:'DIRECT',samples:[one.id],targets:[a.id],repeats:1}
const old=(await get('tasks')).length
const capture=await save(settings)
assert.equal(old,(await get('tasks')).length)
const command=submit(capture)
const [oneRun,sameRun]=await Promise.all([start(capture,command),start(capture,command)])
assert.equal(oneRun.id,sameRun.id)
assert.equal((await get(plans+'/'+capture.id+'/runs/'+command.requestId)).id,oneRun.id)
const {run:first,report:initial}=await finish(oneRun.id)
assert.equal(first.tasks.length,1)
assert.equal(initial.signal,'待指定基线')
const baseline={job:first.tasks[0].id,slot:'A'}
const gate={minInputs:20,passPct:80,regressions:0,failurePct:5,unknownPct:0,latencyDeltaMs:300,
 assessment:'TIMING',hearingPolicy:'STRICT'}
const candidate={...settings,targets:[b.id,c.id],baseline,gate}
const next=await save(candidate,capture)
assert.equal(next.revision,2);assert.equal(next.definition.total,2);assert.equal(next.definition.referenced,1)
await start(next,{...submit(next),revision:1},409)
await start(next,{...submit(next),signature:'expired'},409)
await post(plans+'/preview',{...candidate,baseline:{...baseline,slot:'D'}},400)
const current=await state(next,'ACTIVE')
const ticket=await start(current)
await start(current,submit(current),400)
const {run:active,report}=await finish(ticket.id)
assert.equal(active.tasks.length,2)
assert.equal(report.pairs.length,2)
assert.equal(report.decision,'待验证')
assert.equal(report.small,true)
assert.equal(report.pairs[0].report.gate.minInputs,20)
assert.equal(report.pairs[1].report.rows.length,1)
assert.equal(report.pairs[0].report.columns[0].line.job,baseline.job)
assert.equal(report.pairs[0].report.columns[1].line.job,active.tasks[0].id)
const runPath=runs+'/'+ticket.id
assert.equal((await post(runPath+'/recompute',{})).version,1)
const call=report.pairs[0].report.rows[0].calls[1]
await post('runs/'+call.id+'/review',{verdict:'ISSUE',note:'需核对 '+seed})
assert.equal((await post(runPath+'/recompute',{})).version,2)
assert.equal((await result(ticket.id,1)).manual,0)
assert.equal((await result(ticket.id,2)).manual,1)
assert.equal((await get(runPath)).tasks.length,2)
assert.equal((await get(plans+'/'+next.id)).versions.length,2)
const rerun=await save({...candidate,rerun:true},next)
assert.equal(rerun.definition.total,3)
assert.equal(rerun.definition.referenced,0)
const repeated=await finish((await start(rerun)).id)
assert.equal(repeated.run.tasks.length,1)
assert.equal(repeated.report.pairs.length,2)
assert.equal(repeated.report.pairs[1].report.columns[1].line.slot,'C')
assert.equal(repeated.report.pairs[0].report.columns[0].line.job,repeated.run.tasks[0].id)
assert.equal((await get('jobs/'+baseline.job)).finished,1)
console.log('回归计划通过 单版采集、重复触发去重、过期修订、精确基线、两候选、重跑基线、旧报告留存与重算不重发。')

const extra=await register('ECHO','追加的新版本')
await state(rerun,'ACTIVE')
const version=plans+'/'+rerun.id+'/versions'
const trigger={target:extra.id,revision:rerun.revision}
const linked=await post(version,trigger)
assert.equal((await post(version,trigger)).id,linked.id)
const joined=await finish(linked.id)
assert.equal(joined.run.run.origin,'VERSION')
assert.equal(joined.run.definition.settings.targets[0],extra.id)
assert.deepEqual((await get(plans+'/'+rerun.id)).plan.definition.settings.targets,[b.id,c.id])
await state(rerun,'PAUSED')
await start(rerun,submit(rerun),400)
await state(rerun,'ENDED')
await post(plans+'/'+rerun.id+'/state',{revision:rerun.revision,state:'ACTIVE'},400)
const dash=await get(plans+'/overview')
assert.ok(dash.counts.rounds>=4)
assert.ok(dash.counts.reviews>=1)
console.log('回归计划通过 新版只触发一次、原修订不变、暂停与结束、站内待办。')
