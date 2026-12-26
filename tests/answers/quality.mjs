import assert from 'node:assert/strict'
import {quality,stats,common,changes,missedDetail,qualityTable,choices,generic,joint,checkTask,contentLoss} from '../../frontend/src/analysis/answers/quality.js'

function sample(opinion,verdict='TIMELY',action='WAIT'){
 const scan={action,required:true,evidence:'valid',assistant:{state:'SOUND',peak:122}}
 return {human:opinion&&{decision:opinion},scan,take:{result:{verdict}},complete:{result:{advice:{status:'DIRECT'}}}}
}
function pair(a,b){
 const item={versions:[a,b]}
 Object.assign(a,{pair:item,side:'A'});Object.assign(b,{pair:item,side:'B'})
 return item.versions
}

const [a,b]=pair(sample('COMPLETE'),sample('PARTIAL'))
assert.equal(changes(b),'lost')
assert.ok(missedDetail(b))
const [c,d]=pair(sample('COMPLETE','LATE','REPLY'),sample('NECESSARY','TIMELY','REPLY'))
assert.ok(joint(d));assert.equal(changes(d),'fixed')
assert.deepEqual(common([a,b,c,d]).lost,[b])
assert.deepEqual(common([c,b,d]).fixed,[d])
assert.deepEqual(common([a,d]).pairs,[])
const [e,f]=pair(sample('DIRECT'),sample(null))
assert.equal(quality(e),'pending')
assert.equal(quality(f),'pending')
assert.equal(quality(sample('CLARIFY')),'pending')
assert.ok(!joint(e))
assert.equal(Object.keys(choices)[4],'UNKNOWN')
const no=sample(null,'SILENT')
no.scan.assistant={state:'SILENT',peak:0}
assert.equal(quality(no),'miss')
no.scan.assistant={state:'TRACE',peak:15}
assert.equal(quality(no),'pending')
no.scan.evidence=''
assert.equal(quality(no),'pending')
no.scan.required=false
assert.equal(quality(no),'na')
assert.deepEqual(stats([a,b,c,d,e,f,no]),{n:6,timing:5,ok:3,both:2,miss:1,pending:2,human:5,partial:1,general:0,expectation:0,zero:0})
assert.equal(quality(sample('CHECK_TASK')),'pending')
const [early,off]=pair(sample(null,'EARLY'),sample(null))
for(const v of [early,off]){
 v.sameJudge=true
 v.complete.judge='frozen'
 v.other={result:{advice:{status:v===early?'DIRECT':'UNKNOWN'}}}
}
off.complete.result.advice.status='OFF_TOPIC'
assert.equal(contentLoss(off),'suggested')
assert.match(qualityTable([early,off],['A','B']),/待核的退步线索 1 对/)
assert.doesNotMatch(qualityTable([off],['B']),/退步线索/)
off.complete.judge='different'
assert.equal(contentLoss(off),'')
off.complete.judge='frozen';off.human={decision:'CHECK_TASK'}
assert.equal(contentLoss(off),'')
early.human={decision:'COMPLETE'};off.human={decision:'OFF_TOPIC'}
assert.equal(contentLoss(off),'confirmed')
assert.equal(changes(off),'')
f.other={result:{advice:{status:'PARTIAL'}}}
assert.ok(missedDetail(f))
f.text={customer:{text:'这样就能结出果子了。'}}
assert.ok(checkTask(f))
f.text.customer.text='活动的截止日期是什么时候？'
assert.ok(!checkTask(f))
f.other.result.advice.code='CONTEXT'
assert.ok(checkTask(f))
f.human={decision:'GENERAL'}
assert.ok(!checkTask(f))
assert.ok(!missedDetail(f));assert.ok(generic(f))
assert.match(qualityTable([a,b,c,d],['A','B']),/退步 1 对/)
const selected=[]
qualityTable([a,b,c,d],['A','B'],(rows,label)=>{selected.push([rows,label]);return label})
assert.deepEqual(selected.find(([,label])=>label==='退步 1 对')[0],[b])
assert.deepEqual(selected.find(([,label])=>label==='修复 1 对')[0],[d])
assert.doesNotMatch(qualityTable([b,d],['B']),/退步 1 对/)
assert.match(qualityTable([e],['A']),/待核 1 通/)
const zero=sample(null,'SILENT')
zero.scan.assistant={state:'SILENT',peak:0}
const [single]=pair(zero,sample('COMPLETE'))
assert.match(qualityTable([single,e],['A']),/按时且有效<\/strong><\/td><td><strong>待核 1 通/)
console.log('通过完整性、必要澄清、静音、旧意见、同题去重与人工优先')
