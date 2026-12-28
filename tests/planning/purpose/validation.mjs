import assert from 'node:assert/strict'
import {example} from './fixture.mjs'
import {checkedFacts,samePreview,checkedReference} from '../../../frontend/src/planning/purpose/check.js'
import {evaluate,windowAt} from '../../../frontend/src/planning/purpose/evaluate.js'
import {readiness} from '../../../frontend/src/planning/purpose/readiness.js'
import {defaults} from '../../../frontend/src/shared/gates.js'
import {createDraftStore,planInput} from '../../../frontend/src/planning/draft-store.js'
import {selectionFor} from '../../../frontend/src/planning/selection-change.js'
import {totals} from '../../../frontend/src/planning/scope.js'
const {facts,reference}=example()
facts.revision='fresh'
const input=planInput(facts)
const catalog=new Map(facts.columns.map(c=>[c.target,{reserve:c.unit}]))
assert.equal(checkedFacts(input,facts,catalog),facts)
assert.equal(samePreview(input,facts,facts),true)
for(const edit of [
 p=>p.steps.reverse(),p=>p.steps[0].source='other',p=>p.steps[0].target='other',p=>p.steps[0].reuse=true,
 p=>p.steps[0].round=3,p=>p.samples.reverse(),p=>p.targets.reverse(),p=>p.routeHash='other',p=>p.rules='other',
 p=>p.estimate=7,p=>p.total=1,p=>p.cohort={grouped:1,stamp:'different'}
]){
 const altered=structuredClone(facts)
 edit(altered)
 assert.equal(samePreview(input,facts,altered),false,edit.toString())
}
for(const reserve of [null,'',.2,-1,NaN]){
 const stale=new Map(catalog).set('v0',{reserve})
 assert.throws(()=>checkedFacts(input,facts,stale),/报价|费用/)
}
const actual=[{id:'v0',reserve:.1},{id:'v1',reserve:.4}]
const partial=structuredClone(facts)
partial.steps.forEach((x,i)=>{x.reuse=i!==2;x.source='id'+i})
delete partial.estimate
assert.equal(totals(partial,actual).reserve,.4)
assert.equal(totals(partial,[actual[0],{id:'v1',reserve:null}]).reserve,null)
assert.equal(totals(partial,[{id:'v0',reserve:null},actual[1]]).reserve,.4)
const g={kind:'verify',side:'a',versus:'B',candidate:'B',reference:reference.id}
const store=new Map()
const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
const draft=createDraftStore(storage)
draft.replace(input,{name:'auto',purpose:g})
const base=store.get('vl-draft'),trial=draft.begin('test')
const changed=draft.stage(trial,facts.samples.slice(1),null,false)
assert.equal(store.has('vl-draft-edit'),false)
const chosen=selectionFor(input,trial.info,changed.ids,null,new Map(facts.samples.map(id=>[id,{id}])))
assert.equal(chosen.info.purpose,g)
assert.equal(store.get('vl-draft'),base)
draft.replace(chosen.plan,chosen.info)
draft.purpose({...g,side:'b'})
assert.equal(draft.current(changed),false)
assert.deepEqual(planInput(draft.draft),draft.draft)
assert.ok(!('purpose'in JSON.parse(store.get('vl-draft'))))
const restored=createDraftStore(storage)
restored.undo()
assert.deepEqual(restored.info.purpose,g)
assert.equal(store.get('vl-draft'),base)
const orig=structuredClone(reference)
orig.lineage={batches:[],attempts:[],truncated:true}
orig.revision='old'
assert.equal(checkedReference(g,orig).firstPass,false)
assert.throws(()=>checkedReference({...g,candidate:'C'},orig))
orig.rows[0].b.target=orig.rows[0].a.target
assert.throws(()=>checkedReference(g,orig))
const restricted=structuredClone(facts)
restricted.steps=restricted.steps.filter(c=>c.sample!=='case-0')
restricted.total=restricted.steps.length
const v=evaluate(restricted,reference,g)
assert.equal(v.checked.issues[0].state,'missing')
assert.equal(windowAt(v,6)[0].covered,0)
assert.equal(v.controls.length,1)
restricted.steps=restricted.steps.filter(c=>c.sample==='case-1')
restricted.total=restricted.steps.length
const none=evaluate(restricted,reference,g)
assert.equal(none.controls.length,0)
assert.equal(none.controlGaps.length,1)
for(const n of [8,13,16,17,48,119,120]){
 const {facts:p}=example(n)
 assert.equal(readiness(p,defaults()).range,n===120)
 p.repeats=2
 p.total*=2
 p.steps.push(...p.steps.map(x=>({...x,round:2})))
 const form=readiness(p,defaults())
 assert.equal(form.range,n===120)
 assert.equal(evaluate(p,null,g).lanes[0].distinct,n)
}
const full=example(120).facts
full.holdout={groups:119,grouped:119,fresh:112,seen:7,overlap:3,unknownSpeakers:6,eligible:false}
full.benchmark.seen=[2,3]
full.currentRules='new'
const formal=readiness(full,{...defaults(),maxCost:1,assessment:'TIMING',minHearing:18})
for(const s of ['说话人未知 6','交叉 3','已使用 7','1 题留出状态未知','与当前规则','仅测时序','2 题有历史投递'])
 assert.ok(formal.gaps.some(item=>item.includes(s)),s)
assert.match(formal.later.join(''),/至少复听 18 通.*上限 \$1/)
console.log('PASS 计划、投递、引用、线路、报价与证据变化拒绝，试选隔离与撤销恢复，零覆盖、留出、基准身份、重复和自定义门槛')
