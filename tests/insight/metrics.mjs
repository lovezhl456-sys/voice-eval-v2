import assert from 'node:assert/strict'
import {analyze,quant,delayOf,headline,evidence} from '../../frontend/src/analysis/inspection/data.js'
import {metrics} from '../../frontend/src/analysis/inspection/metrics.js'
import {assess,firstComplete,baselineChoices,calibration,pools,confusion,transitions} from '../../frontend/src/analysis/inspection/compare.js'
import {diagnosis} from '../../frontend/src/analysis/inspection/diagnosis.js'

const run=(id,target,v)=>({id,target,status:v==='ERROR'?'FAILED':v?'DONE':'QUEUED',assistant:!!v&&v!=='ERROR',result:v?{verdict:v,events:[]}:null})
function batch(id,pairs,targets=['one','two']){
 const rows=pairs.map(([a,b,change],i)=>({
  sample:'id'+i,round:1,fingerprint:'fp'+i,mode:'SINGLE',change,
  a:run(id+i+'a',targets[0],a),b:run(id+i+'b',targets[1],b)
 }))
 const columns=['a','b'].map(k=>({compared:1,regressed:1,items:rows.map((r,i)=>({id:r[k].id,change:i===1?'退步':'不可判',reason:i===1?'':'缺证',reused:false}))}))
 const samples=rows.map(x=>({id:x.sample,labelScope:'WAIT_REPLY'}))
 return analyze({id,plan:{rules:'r1',routeHash:'wire',targets},scope:'FIXED',mode:'DIRECT',status:'COMPLETED',
    paired:true,rows,scopeAnalysis:{columns}},new Map(),samples)
}
const old=batch('old',[['EARLY','ERROR','REGRESSED'],['PASS','EARLY','REGRESSED'],['EARLY','REVIEW','BOTH'],['TIMELY','TIMELY','STABLE']])
const m=metrics(old)
assert.equal(headline(old.job).errors,1)
assert.equal(m.failed.count,1)
assert.equal(m.errorLoss.display,'1 / 2')
assert.equal(m.lost.display,'1 / 1')
assert.equal(m.rushA.display,'2 / 4')
assert.equal(m.commonA.display,'0 / 2')
for(const item of Object.values(m)){
 assert.equal(item.entries.filter(v=>v.state!=='out').length,item.total)
 assert.equal(item.entries.filter(v=>v.state==='hit').length,item.count)
 assert.ok(item.count<=item.total)
}
assert.equal(quant([40,10,20,100],.95),91)
assert.equal(quant([]),null)
const t={endMs:600,voiceMs:900,usefulMs:1400,needsAnswer:true}
assert.equal(delayOf(t,'usefulMs'),800)
for(const patch of [{uncertain:true},{needsAnswer:false},{endMs:null},{voiceMs:0},{voiceMs:null},{usefulMs:400}])
 assert.equal(delayOf({...t,...patch},'usefulMs'),null)

const paused=batch('new',[[null,null],['PASS','EARLY'],[null,null],['TIMELY','EARLY']],['v2','b2'])
paused.job.status='PAUSED'
const comparison=assess(old,paused)
assert.equal(comparison.issues.length,2)
assert.equal(comparison.covered.length,0)
assert.equal(comparison.rate,null)
assert.equal(comparison.controlled,false)
assert.equal(transitions(comparison).filter(x=>x.name==='提前出声'&&x.state==='未覆盖').length,2)
assert.ok(comparison.blocks.includes('候选批次尚未完成'))
const current=batch('rerun',[['PASS','ERROR'],['PASS','EARLY'],['EARLY','REVIEW'],['EARLY','TIMELY']],['changed','two'])
assert.equal(assess(old,current).rate,50)
assert.equal(assess(old,current).newly.length,1)
assert.equal(transitions(assess(old,current)).filter(x=>x.state==='本题已恢复').length,1)
current.rows[0].first.official.reused=true
assert.equal(assess(old,current).rate,null)
current.rows[1].row.fingerprint='different'
assert.ok(assess(old,current).blocks.includes('存在缺测或引用'))
current.job.plan.rules='r2'
assert.throws(()=>assess(old,current),/判据/)

const chain=(id,n,parent='',targets=['a','b'])=>({id,parent,targets,moment:'2026-12-0'+n,status:n===1?'INTERRUPTED':'PARTIAL',
 mode:'DIRECT',scopeKey:'key',routeHash:'w',rules:'r1',rounds:1,questions:1})
const history={batches:[chain('candidate',4,'',['c','b']),chain('repeat',3,'once'),chain('once',2,'init'),chain('init',1)],attempts:[
 {sample:'s',slot:'A',target:'a',job:'init',round:1},{sample:'s',slot:'B',target:'b',job:'once',round:1},{sample:'s',slot:'A',target:'a',job:'repeat',round:1}
]}
const options=baselineChoices(history,'candidate')
assert.equal(firstComplete(history,'candidate',options),'once')
assert.equal(firstComplete({...history,truncated:true},'candidate',options),'')
assert.equal(firstComplete({...history,attempts:history.attempts.filter(a=>a.slot==='A')},'candidate',options),'')
const point=(event,seq,valueMs,turn,clock='gateway')=>({event,ms:valueMs,seq,turn,source:'gateway',clock,valueMs})
const events=[point('continuation_wait',1,9380,1),point('commit_final',2,11940,null)]
const spans=points=>diagnosis({...old.calls[0],run:{result:{trace:{points}}}}).spans
assert.equal(spans(events)[0].duration,2560)
assert.equal(spans(events)[0].unbound,true)
assert.equal(spans([events[0],point('commit_final',2,11940,2)]).length,0)
assert.equal(spans([events[0],point('withdraw',2,9800,1),point('commit_final',3,11940,1)]).length,0)
assert.equal(spans([events[0],point('commit_final',2,11940,1,'media')]).length,0)

const state={scan:{turns:[{...t,turn:1}],quality:{}},tasks:[],opinions:[{value:{outcome:'DIRECT',rubricVersion:1},turn:1}],rubrics:[{revision:2,turn:1}]}
const stale=evidence(old.calls[0].run,state)
assert.ok(stale.risks.has('revised'));assert.equal(stale.turns[0].h,undefined)
function turn(i,a,b,group){
 const review=v=>({outcome:v,ratings:{subject:v==='DIRECT'?'YES':'NO'}})
 return {needsAnswer:true,call:{current:{id:'reader'},run:{id:'run'+i}},m:review(a),h:b?{...review(b),seconds:20,sampleGroup:group}:null,
  human:{judge:'rev',source:'reader'},last:!!b,judge:{id:'rev',judge:'astra'}}
}
const set=[turn(1,'PARTIAL','DIRECT','RISK'),turn(2,'DIRECT','PARTIAL','CONTROL'),turn(3,'PARTIAL','PARTIAL','MANUAL'),turn(4,'DIRECT'),turn(5,'PARTIAL')]
const result=calibration(set)
assert.equal(result.matrix.falseAlarm.length,1);assert.equal(result.matrix.miss.length,1)
assert.equal(result.matrix.hit.length,0);assert.equal(result.minutes,null)
assert.equal(confusion(result.list,'subject').miss.length,1)
assert.equal(pools(set).RISK.length,1);assert.equal(pools(set).CONTROL.length,1)
console.log('通过评测分析的分母、首轮、分栏、听点、回归覆盖、来源时钟、抽样及失效意见。')
