import assert from 'node:assert/strict'
import {post,get,seed,url,register,packet,complete} from '../support/instance.mjs'
import {quality as q,material,predict,createRound,desk,vote,seats,round} from '../support/review-fixture.mjs'
const path=q+'policies'
const scene='留出限制'+seed
const held=await material('holdout',scene,'同源'+seed)
const dev=await material('dev',scene,'同源'+seed)
const first=await material('holdout',scene)
const second=await material('holdout',scene)
await predict([held,dev,first,second])
const options=(await get(path)).options.filter(o=>o.scope.scene===scene)
assert.equal(options.length,1);assert.equal(options[0].holdout,2);assert.equal(options[0].live,0)
const newPolicy={operator:'管理员',key:options[0].key,sampleRate:25,risk:1}
const {id}=await post(path,newPolicy)
const act=(action,status=200)=>post(path+'/'+id,{epoch:1,operator:'管理员',action,confirmed:true},status)
const sampled=await act('sample')
assert.equal(sampled.size,2)
const keys=await seats(sampled.round)
for(const reviewer of ['甲','乙']){
 const code=reviewer==='甲'?keys.a:keys.b
 const window=await desk(code,reviewer)
 await vote(window,code,reviewer,{value:'RANGE',startMs:200,endMs:1700})
}
const info=async()=> (await get(path)).cards.find(c=>c.policy.id===id)
const interim=await info()
assert.equal(interim.gauge.required,299);assert.equal(interim.gauge.passed,1)
assert.equal(interim.gauge.upper95,null);assert.equal(interim.gauge.pending,1)
await act('enable',400)
await post('labels/'+first+'/profile',{version:2,quality:'phone',scene,speaker:'同一来源'})
assert.equal((await info()).policy.state,'BLOCKED')
await act('enable',400)
assert.ok((await info()).gauge.stale>=1)
const extra=await material('evaluation','复核'+seed)
await predict([extra])
const request=createRound(extra,2,'BOUNDARY',0)
const test=await post(q+'rounds',request)
const pair=await seats(test.id)
for(const code of [pair.a,pair.b]){
 const name=code===pair.a?'复核甲':'复核乙'
 await vote(await desk(code,name),code,name,{value:'UNSURE'})
}
const item=(await round(test.id)).items[0]
assert.equal(item.state,'CONFLICT')
const judge=await post(q+'judge/'+item.id,{reviewer:'裁决丙',choice:{value:'UNSURE',note:'证据不足'}})
assert.equal(judge.state,'RECHECK')
assert.ok((await get('labels/'+extra)).data.items[0].machine)
const sensitive=await material('train',scene,'同源'+seed,null,true)
const edit={startMs:200,endMs:1700,intent:'turn',tail:'complete',notes:'',status:'approved',text:'仅训练',words:[{word:'仅训练',start:210,end:1640}]}
await post('labels/'+sensitive,{version:1,index:0,item:edit})
await post('labels/'+sensitive+'/export?version=2',{},400)
await post('labels/'+sensitive+'/export?version=1',{},409)
// 原声即使从文件入口重新登记，也要排除已经走过正式回放的录音。
const scene2='原件已用'+seed,source=await material('holdout',scene2)
await predict([source])
const fresh=async()=> (await get(path)).options.some(o=>o.scope.scene===scene2)
assert.ok(await fresh())
const hash=(await get('labels/'+source)).data.track
const audio=await fetch(url+'api/audio/'+hash)
const form=new FormData()
form.set('title',scene2);form.set('mode','SINGLE');form.set('expected','')
form.append('files',await audio.blob(),'played.wav')
const original=await post('samples',form)
assert.equal(original.spec.clips[0],hash)
const target=await register('ECHO','同源检查')
const plan=await packet({title:scene2,targets:[target.id],samples:[original.id],mode:'DIRECT',repeats:1})
await complete((await post('jobs',plan,202)).jobId)
assert.equal(await fresh(),false)
console.log('通过：用过的原声不再校准、训练组同源隔离、同源跨用途隔离、299 组门槛、未结样本不算上界、换录音条件使证据失效、无法裁决保持人工复查。')
