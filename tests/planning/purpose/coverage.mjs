import assert from 'node:assert/strict'
import {example} from './fixture.mjs'
import {evaluate,windowAt} from '../../../frontend/src/planning/purpose/evaluate.js'
import {focusSets} from '../../../frontend/src/planning/purpose/selections.js'
import {readiness} from '../../../frontend/src/planning/purpose/readiness.js'
import {defaults} from '../../../frontend/src/shared/gates.js'
const goal={side:'a',versus:'B'}
const calc=(state,g=goal)=>evaluate(state.facts,state.reference,g)
{
 const x=example()
 let v=calc(x)
 assert.deepEqual(v.lanes.map(l=>l.positions),[[1],[3]])
 assert.deepEqual(windowAt(v,3).map(r=>[r.fresh,r.covered]),[[1,1],[2,1]])
 assert.deepEqual(windowAt(v,0).map(r=>r.covered),[0,0])
 assert.equal(v.bothChanged,true)
 assert.equal(v.lanes[0].ceiling,4)
 assert.equal(v.behavior.length,1)
 x.reference.rows[2].a.verdict='MISSED'
 x.reference.rows[3].a.verdict='REVIEW'
 x.reference.rows[0].a.audio=false
 v=calc(x)
 assert.equal(v.lanes[0].ceiling,1)
 assert.equal(v.lanes[0].gaps.length,3)
 assert.equal(v.lanes[0].issues.length,1)
 x.reference.rows[0].a.verdict='PASS'
 assert.equal(calc(x).lanes[0].issues.length,0)
 assert.equal(evaluate(x.facts,null,goal).lanes[0].issues,null)
}
{
 const x=example()
 x.facts.steps[0].reuse=true
 x.facts.total--
 const l=calc(x).lanes
 assert.equal(l[0].issues[0].state,'reused')
 assert.deepEqual(l[1].positions,[2])
 x.reference.rows[0].a.verdict='REVIEW'
 x.reference.rows[0].sample='other'
 assert.equal(calc(x).lanes[0].gaps.length,1)
 assert.equal(calc(x).lanes[0].gaps[0].reasons.length,2)
 x.reference.rows[0].sample=x.facts.samples[0]
 x.reference.rows[0].fingerprint=''
 assert.equal(calc(x).lanes[0].ceiling,null)
 assert.equal(calc(x).whole,false)
 x.reference.rows[0].fingerprint='other'
 assert.equal(calc(x).lanes[0].rows[0].state,'mismatch')
}
{
 const x=example()
 x.facts.columns[1].inputs=['different','different','audio-case-3','audio-case-2']
 assert.equal(calc(x).within.intersection,2)
 assert.deepEqual(calc(x).plan.columns[1].duplicates,[{input:'different',indices:[0,1]}])
 assert.equal(calc(x).within.paired,0)
 assert.equal(calc(x).whole,false)
 x.facts.rules='other'
 assert.equal(calc(x).lanes[0].ceiling,null)
 assert.equal(calc(x).lanes[0].positions.length,1)
}
{
 const x=example()
 x.reference.rows.reverse()
 assert.equal(calc(x).whole,false)
 assert.equal(calc(x).lanes[0].positions[0],1)
 x.reference.firstPass=false
 x.reference.truncated=true
 assert.ok(calc(x).blocks.some(s=>s.includes('截断')))
}
{
 const x=example()
 const a=x.facts.columns[0],b=x.facts.columns[1]
 const c={...b,slot:'C',target:'third'}
 x.facts.columns.push(c)
 x.facts.targets.push(c.target)
 x.facts.steps.push(...x.facts.steps.filter(s=>s.slot==='A').map(s=>({...s,slot:'C',target:c.target})))
 x.facts.total+=4
 assert.deepEqual(calc(x,{...goal,versus:'C'}).lanes.map(l=>l.slot),['A','C'])
 assert.equal(calc(x,{...goal,side:'a',versus:'C'}).lanes[1].positions[0],10)
 b.target='old1'
 for(const s of x.facts.steps)if(s.slot==='B')s.target=b.target
 assert.equal(calc(x).controlled,true)
 a.target='old0'
 assert.equal(calc(x).changed,false)
 const reversed=calc(x,{...goal,reverse:true,side:'b'})
 assert.equal(reversed.checked.slot,'A')
 assert.equal(reversed.checked.issues[0].position,4)
}
{
 const {reference}=example(7)
 reference.rows[1].group='HOLD'
 reference.rows[2].a.verdict='MISSED'
 reference.rows[3].a.verdict='EARLY'
 const a=focusSets(reference.rows,'a'),b=focusSets(reference.rows,'b')
 assert.deepEqual(a.focus,['case-0','case-2','case-3','case-4','case-5','case-6'])
 assert.deepEqual(a.only,['case-0','case-3','case-4','case-5'])
 assert.deepEqual(b.only,['case-1'])
 assert.deepEqual(b.missing.map(x=>x.number),[2])
}
{
 const {facts}=example(120)
 const run=()=>readiness(facts,defaults())
 assert.equal(run().range,true)
 assert.equal(run().passed,undefined)
 facts.columns[1].inputs[0]=facts.columns[1].inputs[1]
 assert.ok(run().gaps.some(x=>x.includes('重复')))
 facts.benchmark.matched=119
 facts.benchmark.missing=[37]
 facts.benchmark.extra=[42]
 assert.equal(run().range,false)
 assert.ok(readiness(facts,{...defaults(),minInputs:121}).gaps.some(x=>x.includes('121')))
}
console.log('PASS 新发截点、引用、时序、行为、三列、指纹、同类对照、全量范围和独立输入')
