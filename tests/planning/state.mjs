import assert from 'node:assert/strict'
import {createDraftStore,planInput} from '../../frontend/src/planning/draft-store.js'
import {difference,selectionFor,summarizeChange} from '../../frontend/src/planning/selection-change.js'
import {matchesPreview} from '../../frontend/src/planning/validation.js'

const all=Array.from({length:48},(_,i)=>'sample-'+i)
const index=new Map(all.map(id=>[id,{id,title:'同名'}]))
const group=(n,name)=>({id:'group-'+n,samples:all.slice(0,n),name})
const full=group(48,'固定组'),subset=group(40,'冻结组')
const storage=()=>{
 const records=new Map()
 return {getItem:key=>records.get(key)??null,setItem:(key,value)=>records.set(key,value),removeItem:k=>records.delete(k)}
}
const s=storage()
let store=createDraftStore(s)
function choose(ids,g){
 const {plan,info}=selectionFor(store.draft,store.info,ids,g,index)
 store.replace(plan,info)
}
const set=g=>choose(g.samples,g)
set(full)
store.draft.targets=['B','A'];store.save()
const original=planInput(store.draft)
set(subset)
const a=planInput(store.draft)
const price=reserve=>[{id:'A',reserve},{id:'B',reserve:.05}]
assert.match(summarizeChange(original,a,price(.45)),/96 → 80 通.*24.00 → \$20.00/)
for(const value of [null,undefined,'',-1,'n/a'])assert.match(summarizeChange(original,a,price(value)),/待核对 → 待核对/)
assert.equal(a.title,subset.name)
assert.deepEqual(a.targets,['B','A'])
store=createDraftStore(s)
store.undo()
assert.deepEqual(store.draft,original)
assert.throws(()=>store.undo())
set(subset)
const edit=store.begin('visit')
const fewer=a.samples.slice(1)
store.stage(edit,fewer)
store=createDraftStore(s)
assert.deepEqual(store.draft,a)
assert.deepEqual(store.begin('visit').ids,fewer)
assert.deepEqual(store.begin('other').ids,a.samples)
store.draft.repeats=2;store.save()
assert.equal(store.current(store.begin('visit')),false)
assert.throws(()=>store.stage(edit,fewer))
assert.throws(()=>store.undo())
store.undo(true)
assert.deepEqual(store.draft,original)
set(subset)
choose(fewer)
assert.equal(store.draft.title,'自选 39 题')
assert.equal(store.info.group,subset.id)
assert.deepEqual(store.previous.plan,a)
set(full)
assert.equal(store.draft.title,full.name)
for(const title of ['测试名称',full.name]){
 store.draft.title=title;store.save(true)
 set(subset)
 assert.equal(store.draft.title,title)
 assert.equal(store.info.name,'manual')
 assert.equal(createDraftStore(s).info.name,'manual')
 set(full)
}
const legacy=storage()
const unsafe={...a,signature:'stale',budget:1,authorized:true,requestId:'stale',holdoutStamp:'stale',steps:[1],estimate:20}
legacy.setItem('vl-draft',JSON.stringify(unsafe))
store=createDraftStore(legacy)
assert.equal(store.info.name,'legacy')
assert.deepEqual(store.draft,a)
assert.deepEqual(JSON.parse(legacy.getItem('vl-draft')),a)
set(full)
assert.equal(store.draft.title,subset.name)
assert.doesNotMatch(legacy.getItem('vl-draft-state'),/stale|authorized|budget|requestId|steps|estimate/)
const swap=[all[41],...a.samples.slice(1)]
const changed=difference(a.samples,swap)
assert.deepEqual(changed.added,[all[41]])
assert.deepEqual(changed.removed,[all[0]])
assert.equal(changed.kept,39)
assert.equal(changed.reordered.length,0)
assert.deepEqual(difference(a.samples,fewer).reordered,[])
const move=[a.samples[1],a.samples[0],...a.samples.slice(2)]
assert.deepEqual(difference(a.samples,move).reordered,move.slice(0,2))
assert.throws(()=>choose(move,subset))
assert.throws(()=>choose(['unknown']))
assert.throws(()=>choose([]))
const special=[
 {...original,basis:'job',basisSlot:'C',targets:[],selection:{job:'job',runs:['C-2']},repeats:2},
 {...original,selection:{job:'from',runs:['failed']}},
 planInput({mode:'INBOUND',targets:['B']})
]
for(const p of special){
 store.replace(p,{name:'auto'})
 store.stage(store.begin('guard'),fewer)
 assert.deepEqual(store.draft,p)
 set(subset)
 assert.deepEqual(store.draft,planInput({title:subset.name,samples:subset.samples}))
 assert.equal(store.current(store.begin('guard')),false)
 assert.deepEqual(store.begin('guard').ids,fewer)
 store.undo()
 assert.deepEqual(store.draft,p)
 store.stage(store.begin('old'),all)
 store.clear()
 assert.deepEqual(store.begin('old').ids,[])
 assert.equal(store.previous,undefined)
}
const input=planInput({...unsafe,targets:['C'],samples:['a'],repeats:2,basis:'task',basisSlot:'C',selection:{job:'task',runs:['C-2'],signature:'bad'}})
const p={...input,signature:'new',estimate:0,total:1,steps:[{sample:'a',target:'C',slot:'B',round:2,source:'C-2',reuse:false}]}
assert.equal(matchesPreview(input,p),true)
for(const invalid of [{targets:['B']},{basisSlot:'A'},{selection:null},{estimate:null},{signature:''},{total:2},{samples:['b']},
 {selection:{job:'task',runs:['C-1']}},{steps:[{...p.steps[0],slot:'C'}]},{steps:[p.steps[0],p.steps[0]]}])
 assert.equal(matchesPreview(input,{...p,...invalid}),false)
const failed=storage()
store=createDraftStore(failed)
set(full)
const write=failed.setItem
failed.setItem=(k,v)=>{if(k==='vl-draft')throw Error('quota');write(k,v)}
assert.throws(()=>set(subset))
assert.deepEqual(store.draft.samples,full.samples)
assert.deepEqual(createDraftStore(failed).draft.samples,full.samples)
console.log('通过 计划字段、命名和旧草稿、撤销冲突、过期暂选、同名题替换与调序、未知预留、投递范围、存储失败回滚。')
