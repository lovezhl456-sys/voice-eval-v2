// 结构交集、输入交集、可判时序和新发覆盖分别检验。只用合成标识。
import assert from 'node:assert/strict'
import {example} from './fixture.mjs'
import {evaluate,windowAt} from '../../../frontend/src/planning/purpose/evaluate.js'

const compare=(state,goal={})=>evaluate(state.facts,state.reference,{kind:'compare',side:'a',candidate:'B',versus:'B',...goal})
function replace(facts,index,name){
 const prior=facts.samples[index]
 facts.samples[index]=name
 facts.fingerprints[index]='fp-'+name
 for(const t of facts.steps)if(t.sample===prior)t.sample=name
 for(const c of facts.columns)c.inputs[index]='audio-'+name
}
function check(v,expected,within){
 const x=v.across
 assert.ok(x,'缺少跨批受检列统计')
 assert.deepEqual([x.prior,x.current,x.matched,x.priorOnly,x.currentOnly,x.intersection],expected)
 assert.deepEqual([v.within.paired,v.within.total,v.within.intersection],within)
}
{
 const x=example(3)
 replace(x.facts,0,'case-1b');replace(x.facts,2,'case-4')
 const v=compare(x)
 check(v,[3,3,1,2,2,1],[3,3,3])
 assert.equal(v.whole,false)
 assert.equal(v.checked.ceiling,1)
 assert.deepEqual(v.across.matches.map(r=>[r.number,r.entry.sampleIndex]),[[2,1]])
 assert.equal(evaluate(x.facts,null,v.goal).across,null)
 // 相同输入不同用例不可凑成同题。指纹变化也不改变独立输入的交集。
 x.facts.columns[0].inputs[0]='audio-case-0'
 check(compare(x),[3,3,1,2,2,2],[2,3,2])
 x.facts.fingerprints[1]='other'
 check(compare(x),[3,3,0,3,3,2],[2,3,2])
 x.reference.rows[1].fingerprint=''
 check(compare(x),[3,3,null,null,null,2],[2,3,2])
 assert.equal(compare(x).checked.ceiling,null)
 assert.equal(compare(x).across.pending.length,1)
 x.reference.rows[2].a.input=null
 check(compare(x),[3,3,null,null,null,null],[2,3,2])
}
{
 const x=example(48)
 replace(x.facts,0,'unrelated')
 check(compare(x),[48,48,47,1,1,47],[48,48,48])
 const y=example(48)
 y.facts.repeats=2
 y.facts.steps.push(...y.facts.steps.map(s=>({...s,round:2})))
 y.facts.total*=2
 for(const r of y.reference.rows.slice(0,7))r.a.verdict='REVIEW'
 const twice=compare(y)
 check(twice,[48,96,48,0,48,48],[96,96,48])
 assert.equal(twice.checked.ceiling,41)
 assert.equal(twice.whole,false)
 assert.ok(twice.across.added.every(r=>r.round===2))
 for(const n of [8,120]){
  const z=example(n)
  z.reference=example(48).reference
  z.facts.rules='other'
  for(let i=0;i<n;i++)replace(z.facts,i,'new-'+i)
  if(n===120)for(const c of z.facts.columns){c.inputs[9]=c.inputs[0];c.inputs[11]=c.inputs[1]}
  const v=compare(z)
  check(v,[48,n,0,48,n,0],[n,n,n===8?8:118])
  assert.equal(v.compatible,false)
  assert.equal(v.checked.ceiling,null)
 }
}
{
 const x=example()
 x.reference.rows.reverse()
 let v=compare(x)
 check(v,[4,4,4,0,0,4],[4,4,4])
 assert.equal(v.whole,false)
 x.reference.truncated=true
 v=compare(x)
 assert.ok(v.blocks.some(s=>s.includes('截断')))
 x.facts.routeHash='another'
 v=compare(x)
 check(v,[4,4,4,0,0,4],[4,4,4])
 assert.equal(v.checked.ceiling,null)
 // 缺少所选列时不允许回落到 A 或默认 B。
 v=compare(x,{side:'b',versus:'C'})
 check(v,[4,null,null,null,null,null],[null,null,null])
 assert.equal(v.checked.delivery,null)
}
{
 const x=example(3)
 const c={...structuredClone(x.facts.columns[1]),slot:'C',target:'old1'}
 c.inputs[1]='changed'
 x.facts.columns.push(c)
 x.facts.targets.push(c.target)
 x.facts.steps.push(...x.facts.steps.filter(s=>s.slot==='B').map(s=>({...s,slot:'C',target:c.target})))
 x.facts.total+=3
 x.reference.candidate='C'
 for(const r of x.reference.rows)r.b.slot='C'
 const g={versus:'C',candidate:'C'}
 check(compare(x,g),[3,3,3,0,0,3],[2,3,2])
 const selected=compare(x,{...g,side:'b'})
 check(selected,[3,3,2,1,1,2],[2,3,2])
 assert.equal(selected.checked.original,'C')
 assert.equal(selected.checked.slot,'C')
 const switched=compare(x,{...g,side:'b',reverse:true})
 check(switched,[3,3,3,0,0,3],[2,3,2])
 assert.equal(switched.checked.slot,'A')
 check(compare(x,{...g,reverse:true}),[3,3,2,1,1,2],[2,3,2])
}
{
 const x=example(3)
 const {facts:p,reference:r}=x
 p.columns[0].target='old1'
 for(const [i,t]of p.steps.entries()){
  if(t.slot==='A'){
   t.target='old1';t.reuse=true;p.total--
   p.origins.push({index:i,run:r.rows[p.samples.indexOf(t.sample)].b.run,slot:'B',job:r.id,target:'old1'})
  }
 }
 const g={side:'b',reverse:true}
 let v=compare(x,g)
 check(v,[3,3,3,0,0,3],[3,3,3])
 assert.deepEqual(v.checked.delivery,{fresh:0,reused:3,slots:['B']})
 assert.equal(v.peer.delivery.fresh,3)
 assert.equal(v.checked.ceiling,0)
 assert.equal(v.checked.positions.length,0)
 assert.ok(!v.blocks.some(s=>/复跑|重试/.test(s)))
 const item=p.steps.find(t=>t.slot==='A'&&t.sample==='case-1')
 item.reuse=false;p.total++
 v=compare(x,g)
 assert.deepEqual(v.checked.delivery,{fresh:1,reused:2,slots:['B']})
 assert.deepEqual(v.checked.positions,[3])
 assert.deepEqual(windowAt(v,2).map(l=>l.covered),[1,0])
 assert.deepEqual(windowAt(v,3).map(l=>l.covered),[1,1])
 assert.equal(v.checked.ceiling,1)
}
{
 const x=example(2)
 replace(x.facts,0,'new')
 x.facts.fingerprints[0]=''
 const v=compare(x)
 check(v,[2,2,null,null,null,1],[2,2,2])
 assert.deepEqual(v.across.added,[])
 assert.equal(v.across.unverified.length,1)
 // 已有目标相同也不能用不完整的历史列认定同版。
 x.reference.rows[0].a=null
 assert.equal(compare(x).checked.changed,null)
 x.facts.columns[1].inputs[1]=''
 const partial=compare(x,{side:'b'})
 assert.equal(partial.within.intersection,null)
 assert.equal(partial.within.paired,null)
 assert.equal(partial.across.matched,null)
 assert.equal(partial.across.intersection,null)
}
console.log('PASS 跨批与同批分母、纯引用与混合新发、三列切换、反转、缺证、零重合、顺序及遍次')
