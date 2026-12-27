import assert from 'node:assert/strict'
import {fixture} from './fixture.cjs'
import {analyze} from '../../../frontend/src/analysis/inspection/data.js'
import {metrics} from '../../../frontend/src/analysis/inspection/metrics.js'
import {clear,resolve,rowKey,slot,difference,uniqueSamples} from '../../../frontend/src/analysis/inspection/range/selection.js'
import {current,restore,changeVersion} from '../../../frontend/src/analysis/inspection/range/route.js'
import {replaceSet,summarizeChange} from '../../../frontend/src/planning/selection-change.js'

const data=fixture()
function context(vs='B',metric='unknown',filters={state:'hit',group:'WAIT'}){
 const view=analyze(data.job('now',vs),new Map(),data.samples)
 return {view,m:metrics(view),metric,side:'b',tab:'records',filters:{...clear(),...filters}}
}
const ctx=context()
const range=resolve(ctx)
assert.equal(range.items.length,17)
assert.equal(range.metric.count,41)
assert.equal(range.metric.entries.length,48)
assert.equal(range.metric.paired,true)
assert.equal(ctx.m.slower.paired,true)
assert.equal(slot(ctx),'B')
assert.equal(resolve({...ctx,filters:{...clear(),state:'hit',page:3}}).rows.length,5)
assert.equal(resolve({...ctx,filters:{...clear(),state:'hit',page:3}}).items.length,41)
assert.equal(resolve(context('B','all',{page:12})).repage,true)
assert.equal(resolve(context('B','all',{side:'A'})).items.length,48)
assert.equal(resolve(context('B','earlyB',{state:'hit'})).items.length,2)
assert.equal(resolve(context('C','earlyC',{state:'hit'})).items.length,4)
assert.equal(resolve(context('C','failedC',{state:'hit'})).items.length,0)
for(const c of [context('C','earlyB'),context('C','all',{side:'B'}),context('C','unknown',{side:'A'}),
 context('C','unknown',{group:'invalid'}),context('C','constructor'),{...ctx,base:'stale',referenceNote:'失效'}])
 assert.ok(resolve(c).error)
const chosen=context('B','earlyB',{side:'B',state:'hit',q:'仅本标签页'})
const url=changeVersion(chosen,'C')
assert.ok(url.includes('metric=earlyC')&&url.includes('lane=C')&&url.includes('local=1'))
assert.ok(!decodeURIComponent(url).includes('仅本标签页'))
const params=url.split('?')[1],path='#'+url
const restored=restore(params,{records:true},{inspection:{path,search:'仅本标签页'}},path)
assert.equal(restored.filters.q,'仅本标签页')
assert.equal(restore(params,{records:true},{},path).privateMissing,true)
assert.ok(restore(params,{records:true},{inspection:{path:'#other',search:'词'}},path).invalid)
for(const x of ['state=bad','page=-1','page=NaN','page=2.5','side=d'])assert.ok(restore(x,{},null,'').invalid)
assert.match(current(ctx),/group=WAIT/)
const check=c=>resolve({...c,expected:range.snapshot}).delta
assert.equal(check(context()),null)
data.swap=true
assert.equal(check(context()).order,true)
data.swap=false;data.removed=true
assert.deepEqual(check(context()).removed,[4])
data.removed=false
for(const k of ['a','b']){
 const c=context()
 c.view.job.rows[2][k].id='replaced'
 assert.deepEqual(check(c).changed,[3])
}
const swapped=structuredClone(range.snapshot)
swapped.rows[0][0]='new'
const diff=difference(range.snapshot,swapped)
assert.deepEqual([diff.old,diff.now,diff.removed,diff.added],[17,17,[1],[1]])
assert.equal(check(context('C')).version,true)
const repeat=fixture(8,2)
const view=analyze(repeat.job('now'),new Map(),repeat.samples)
const rows=resolve({...ctx,view,m:metrics(view),metric:'all',filters:clear()})
assert.equal(rows.items.length,32)
assert.equal(new Set(rows.items.map(x=>rowKey(x,false))).size,32)
assert.deepEqual(uniqueSamples(rows.items),repeat.sets[0].samples)
assert.notEqual(rowKey({...rows.items[0],turn:1},false),rowKey({...rows.items[0],turn:2},false))
const old={samples:data.sets[0].samples,title:'自定义标题',mode:'DIRECT',targets:['C','B'],repeats:1,auth:true,signature:'old'}
const next=replaceSet(old,data.sets[1],data.samples,data.sets)
assert.deepEqual(next,{samples:data.sets[1].samples,title:old.title,mode:old.mode,targets:old.targets,repeats:1})
assert.notEqual(old.targets,next.targets)
assert.match(summarizeChange(old,next,data.targets),/96 → 80 通.*24\.00.*20\.00/)
assert.equal(replaceSet({...old,repeats:2},data.sets[1],data.samples,data.sets).repeats,2)
for(const lock of [{basis:'older'},{selection:{job:'old'}},{mode:'INBOUND'}])
 assert.deepEqual(Object.keys(replaceSet({...old,...lock},data.sets[1],data.samples,data.sets)).sort(),['samples','title'])
for(const samples of [[],['absent'],['unit-1','unit-1']])
 assert.throws(()=>replaceSet(old,{samples},data.samples,data.sets))
console.log('通过 筛选、分页、成对与分侧、三列、隐私、清单差异、精确去重及换题费用。')
