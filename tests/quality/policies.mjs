import assert from 'node:assert/strict'
import {get,post,seed,waitFor} from '../support/instance.mjs'
import {quality as q,material,seats,round,desk,vote,predict} from '../support/review-fixture.mjs'

const scene='长停顿'+seed
const cp=q+'policies'
const mix=async(n,split,name=scene)=>{const ids=[];for(let i=0;i<n;i++)ids.push(await material(split,name));return ids}
const live=await mix(6,'evaluation')
const held=await mix(58,'holdout')
const pair=await material('holdout',scene,'同人'+seed)
const pair2=await material('holdout',scene,'同人'+seed)
const outside=await material('evaluation','不同场景'+seed)
const training=await material('train',scene)
await predict([...live,...held,pair,pair2,outside,training])
const find=r=>r.options.find(x=>x.scope.scene===scene&&x.scope.field==='BOUNDARY')
const opt=find(await get(cp))
assert.ok(opt)
assert.equal(opt.holdout,59);assert.equal(opt.candidates,60)
assert.equal(opt.live,6)
const cfg={key:opt.key,risk:5,sampleRate:20,operator:'策略复核'}
await post(cp,{...cfg,risk:6},400)
await post(cp,{...cfg,key:'未校准的字段'},400)
const {id}=await post(cp,cfg)
const control=(action,status=200,confirmed=true,epoch=1)=>post(cp+'/'+id,{action,epoch,operator:'策略复核',confirmed},status)
const card=async()=> (await get(cp)).cards.find(c=>c.policy.id===id)
const picks=async()=> (await get(q+'picks')).filter(p=>p.policy===id)
assert.equal((await card()).gauge.required,59)
await control('enable',400)
const batch=await control('sample')
assert.equal(batch.size,59)
assert.equal((await card()).gauge.pending,59)
assert.deepEqual(await picks(),[])
await control('enable',400)
const links=await seats(batch.round)
for(const code of [links.a,links.b]){
 const name=code===links.a?'甲':'乙'
 for(let i=0;i<59;i++){
  const one=await desk(code,name)
  assert.equal(one.subject,'BOUNDARY')
  assert.equal(one.duration>=2000,true)
  await vote(one,code,name,{value:'RANGE',startMs:200,endMs:1700})
 }
 assert.equal((await desk(code,name)).finished,true)
}
const g=(await card()).gauge
assert.equal(g.ready,true);assert.equal(g.passed,59);assert.ok(g.upper95<.05)
assert.deepEqual(await picks(),[])
await control('enable',400,false)
const res=await control('enable')
assert.equal(res.held,2);assert.equal(res.added,4)
const entries=await picks()
assert.equal(entries.length,4)
assert.ok(entries.every(x=>live.includes(x.annotation)&&x.prediction.startMs===200&&x.field==='BOUNDARY'))
for(const doc of live){
 const original=(await get('labels/'+doc)).data
 assert.equal(original.version,2)
 assert.equal(original.items[0].machine,true)
 assert.equal(original.items[0].status,'pending')
}
assert.equal((await control('collect')).added,0)
const next=await material('evaluation',scene)
await predict([next])
await waitFor(cp,body=>body.cards.some(c=>c.policy.id===id&&c.live===7&&c.unprocessed===0),80)
const extra=await card()
assert.ok(extra.effective===5||extra.effective===4&&extra.rounds.some(r=>r.kind==='SPOT'&&r.total===1))
assert.equal((await get('labels/'+next)).data.version,2)
const check=await seats(res.round)
for(const [code,name,endMs] of [[check.a,'甲',1700],[check.b,'乙',1250]]){
 const one=await desk(code,name)
 await vote(one,code,name,{value:'RANGE',startMs:200,endMs})
}
assert.equal((await round(res.round)).items[0].state,'CONFLICT')
assert.equal((await card()).policy.state,'BLOCKED')
assert.deepEqual(await picks(),[])
await control('enable',400)
await control('restart')
assert.equal((await card()).gauge.sampled,0)
assert.equal((await card()).available,0)
await control('sample',400,true,2)
await control('stop',409,true,1)
await control('stop',200,true,2)
assert.equal((await card()).policy.state,'STOPPED')
assert.deepEqual(await picks(),[])
console.log('通过：60 份留出按同源去重为 59 组，两席完成 118 次独立提交。未启用零采纳，启用后 6 条扣留 2 条，自动处理新增记录，抽检分歧整组回退，旧组不能重用。')
