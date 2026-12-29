// 五题算例独立构造原判断和人工意见，覆盖题次、物理投递和话轮三种分母。
import assert from 'node:assert/strict'
import {coverage,redacted} from '../../../frontend/src/analysis/inspection/pairs/coverage.js'
import {evaluatePair,nextSide,reason,initialScope} from '../../../frontend/src/analysis/inspection/pairs/eligibility.js'

const facts={bindings:new Map(),sources:new Map()}
function example(n,a,b,options={}){
 const {sample='item'+n,round=1,turns=1,candidate='B'}=options
 const row={sample,round,fingerprint:sample+'fp'}
 const item={n,row,group:'OPEN',behavior:n<=2?'保持':'不可判'}
 item.cells=[a,b].map((outcome,i)=>{
  const side=i?candidate:'A',id='source'+n+side
  facts.bindings.set(id,{run:id,input:sample,turns,slot:side})
  return {side,k:i?'b':'a',item,run:{id,caller:'u',assistant:'a'},state:{eligible:true,stamp:id+'v'},
   risks:new Set(),done:true,known:true,turns:Array.from({length:turns},(_,j)=>({
    turn:j+1,needsAnswer:true,rule:{turn:j+1,revision:1},
    result:{cue:{useful:{ms:123}}},m:{outcome:'DIRECT'},
    last:outcome?{turn:j+1,revision:1,value:{outcome,reviewer:'不可导出',reason:'原文',playback:'UNKNOWN',rubricVersion:1}}:null
   }))}
 })
 item.first=item.cells[0];item.second=item.cells[1]
 return item
}
const cases=[example(1),example(2,'DIRECT','CLARIFY'),example(3,'DIRECT','OFF_TOPIC'),example(4,'PARTIAL'),example(5,'UNKNOWN','UNKNOWN')]
const rows=()=>cases.map(x=>evaluatePair(x,facts))
const initial=new Set([rows()[1].id])
const counts=v=>['original','both','overlap','added','missing','one','previous','fresh','expired'].map(k=>v.buckets[k].length)
assert.deepEqual(initialScope(cases,4).map(r=>r.n),[2,3,4])
assert.deepEqual(initialScope(cases,0),cases)
let state=coverage(rows(),initial)
assert.deepEqual(counts(state),[2,2,1,1,2,1,1,1,0])
assert.deepEqual(nextSide(rows()[3]),{side:'b',turn:1})
assert.equal(state.totals.positive,3);assert.equal(state.totals.complete,0)
assert.deepEqual(redacted(state).lists.added.numbers,[3])
assert.doesNotMatch(JSON.stringify(redacted(state)),/不可导出|原文|item3|source3/)
const both=new Set(rows().filter(r=>r.both).map(r=>r.id))
for(const c of cases[2].cells)c.turns[0].rule.revision++
state=coverage(rows(),both)
assert.deepEqual(counts(state),[2,1,1,0,3,1,2,0,1])
assert.equal(rows()[2].stale,true)
assert.equal(rows()[0].both,false)
const pending=example(10,'UNKNOWN')
pending.first.turns[0].last.value.playback='CUT'
assert.deepEqual(nextSide(evaluatePair(pending,facts)),{side:'b',turn:1})
const partial=coverage([evaluatePair(pending,facts)],new Set())
assert.deepEqual([partial.totals.cut,partial.totals.explicit,partial.totals.unmarked],[1,0,1])
const test=example(6,'GENERAL','NO_AUDIO',{candidate:'C',turns:2})
const check=()=>evaluatePair(test,facts)
assert.ok(check().both)
test.second.turns[1].last=null
assert.ok(!check().both)
assert.deepEqual(nextSide(check()),{side:'b',turn:2})
test.second.turns.pop()
assert.match(check().blocked,/轮次/)
test.first.turns.pop()
assert.match(check().blocked,/轮次/)
test.second.failed=true
assert.equal(reason(test),'failed')
const old=example(7,'DIRECT','OFF_TOPIC')
for(const c of old.cells){c.turns[0].rule=null;c.turns[0].last.value.rubricVersion=0}
assert.equal(evaluatePair(old,facts).both,false)
const x=example(8,'DIRECT','PARTIAL',{sample:'same'}),y=example(9,'DIRECT','PARTIAL',{sample:'same',round:2})
x.first.reused=true
const count=()=>coverage([x,y].map(t=>evaluatePair(t,facts)),new Set())
assert.deepEqual([count().runs,count().inputs,count().buckets.both.length],[4,1,2])
y.first.current={id:'other'}
assert.equal(count().buckets.both.length,1)
assert.equal(redacted(count()).items[1].sides[0].turns[0].outcome,null)
y.first.current=null
facts.bindings.get(y.first.run.id).input='different'
assert.match(evaluatePair(y,facts).blocked,/输入/)
y.first.run.id=y.second.run.id
assert.match(evaluatePair(y,facts).blocked,/同一投递/)
assert.equal(count().runs,3)
for(const g of ['ASR','HOLD','ACTION']){
 x.group=g
 assert.equal(evaluatePair(x,facts).both,false)
 assert.equal(coverage([evaluatePair(x,facts)],new Set()).buckets.neither.length,0)
}
x.cells.pop()
assert.equal(evaluatePair(x,facts).blocked,'单列记录')
console.log('PASS 五题原判与人工集合、修订失效、负面意见、缺轮、A 对 C、重复输入与同一投递、脱敏名单')
