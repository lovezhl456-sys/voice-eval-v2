import assert from 'node:assert/strict'
import {get,post,seed,waitFor} from '../support/instance.mjs'
import {quality as q,baseReview,material,createRound,seats,round,desk,vote} from '../support/review-fixture.mjs'

const id=await material(),url='labels/'+id
const turn={index:0,version:1,item:baseReview,action:'WAIT',untilMs:2060}
await post(url,{...turn,reviewBy:'invalid'},400)
await post(url,{...turn,reviewBy:'assisted'})
await post(url,{...turn,version:2,reviewBy:'manual',item:{...baseReview,status:'transcribed'}})
const value=(await get(url)).data.items[0]
assert.deepEqual(value.reviews,{timing:true,text:true,complete:false})
assert.deepEqual(value.reviewSources,{timing:'assisted',text:'manual'})
assert.equal(value.reviewBy,'manual')
const make=url+'/cases',preview=make+'/preview'
const timing={version:3,index:0,fromMs:0,toMs:2300,title:seed,expected:'',instruction:''}
const asr={...timing,purpose:'text',fromMs:200,toMs:1700}
await post(preview,{...asr,expected:'不能混作回答'},400)
await post(preview,{...asr,fromMs:0},400)
const p=await post(preview,asr)
const sample=(await post(make,{request:asr,signature:p.signature})).sample
assert.equal(p.action,'ASR');assert.equal(sample.spec.expected,'')
assert.equal(JSON.parse(sample.spec.rule).labelEvent.reference,baseReview.text)
const packet=createRound(id,3)
const {id:panel}=await post(q+'rounds',packet)
assert.equal((await post(q+'rounds',packet)).id,panel)
await post(q+'rounds',{...packet,title:'被替换'},400)
const key=await seats(panel),first=await desk(key.a,'Reviewer A')
assert.equal(first.stage,'FIRST')
assert.equal(Buffer.from(first.audio,'base64').length,44+32*1700)
for(const field of ['task','reference','proposal','source','version','votes','notes','title','expected','track'])assert.equal(Object.hasOwn(first,field),false)
assert.equal(JSON.stringify(first).includes(baseReview.text),false)
await vote({...first,stage:'FINAL'},key.a,'Reviewer A',{value:'REPLY'},409)
await vote(first,key.a,'Reviewer A',{value:'REPLY'})
await vote(first,key.a,'Reviewer A',{value:'REPLY'},409)
const after=await desk(key.a,'Reviewer A')
assert.equal(after.stage,'FINAL')
assert.equal(after.initial,'REPLY')
assert.equal(Buffer.from(after.audio,'base64').length,44+32*2300)
await vote(after,key.a,'Reviewer A',{value:'WAIT'})
const partial=(await round(panel)).items[0]
assert.equal(partial.state,'OPEN')
const attempt={requestId:'test-repeat-'+seed,engine:'basic',context:'PREFIX'}
await post(q+'rechecks/'+partial.id,attempt,400)
await post(q+'replay/'+partial.id,{},400)
for(const field of ['task','votes','decision'])assert.equal(Object.hasOwn(partial,field),false)
await desk(key.b,'ＲＥＶＩＥＷＥＲ a',400)
await desk(key.a,'另一个人',400)
const other=await desk(key.b,'乙')
assert.equal(other.stage,'FIRST');assert.ok(!other.initial)
await vote(other,key.b,'乙',{value:'WAIT'})
await vote(await desk(key.b,'乙'),key.b,'乙',{value:'WAIT'})
const dispute=(await round(panel)).items[0]
assert.equal(dispute.state,'CONFLICT');assert.equal(dispute.votes.length,4)
await post(preview,timing,400)
const route=q+'rechecks/'+dispute.id
const started=await post(route,attempt)
assert.deepEqual(await post(route,attempt),started)
await post(route,{...attempt,context:'FULL'},400)
const beforeResult=await waitFor(route,v=>v.entries[0]?.state==='COMPLETED')
assert.equal(beforeResult.entries.length,1)
assert.equal(beforeResult.entries[0].result.toMs,1700)
await post(route,{...attempt,requestId:'test-complete-'+seed,context:'FULL'})
const fullResult=await waitFor(route,v=>v.entries.length===2&&v.entries[0]?.state==='COMPLETED')
assert.equal(fullResult.entries[0].result.toMs,2300)
assert.deepEqual((await round(panel)).items[0],dispute)
const judge={reviewer:'第三人',choice:{value:'WAIT',note:'复听后确认'},elapsed:1200}
await post(q+'judge/'+dispute.id,{...judge,reviewer:'乙'},400)
await post(q+'judge/'+dispute.id,{...judge,choice:{value:'WAIT'}},400)
await post(q+'judge/'+dispute.id,judge)
await post(q+'judge/'+dispute.id,judge,409)
await post(route,{...attempt,requestId:'test-after-'+seed},400)
const settled=(await round(panel)).items[0]
assert.equal(settled.state,'DECIDED');assert.equal(settled.votes.length,5)
assert.equal((await get(q+'advice/'+dispute.id+'?annotation='+id)).decision.value,'WAIT')
assert.equal((await post(preview,timing)).action,'WAIT')
assert.equal((await get(url)).data.version,3)
await post(url,{...turn,version:3,item:{...baseReview,text:'修订了原话'}})
assert.deepEqual((await get(url)).data.items[0].reviews,{timing:true,text:false,complete:false})
assert.deepEqual((await get(url)).data.items[0].reviewSources,{timing:'unspecified'})
await post(preview,{...asr,version:4},400)
await post(url,{...turn,version:4,item:{...baseReview,status:'transcribed',endMs:1600}})
assert.deepEqual((await get(url)).data.items[0].reviews,{timing:false,text:true,complete:false})
await post(preview,{...timing,version:5},400)
const gap=(await post(q+'rounds',createRound(id,5,'GAP'))).id
const links=await seats(gap)
for(const code of [links.a,links.b]){
 const open=await desk(code,code===links.a?'甲':'乙')
 assert.ok(open.duration<=700)
 await vote(open,code,code===links.a?'甲':'乙',{value:'SPEECH',startMs:5,endMs:80})
}
const gapResult=(await round(gap)).items[0]
assert.equal(gapResult.state,'AGREED')
assert.equal(Boolean(gapResult.matched),false)
assert.equal(gapResult.decision.startMs,gapResult.task.from+5)
const blank=await material()
const miss=await post(q+'rounds',createRound(blank,1,'GAP'))
assert.equal((await desk((await seats(miss.id)).a,'甲')).duration,2300)
assert.equal((await get('labels/'+blank)).data.items.length,0)
console.log('通过：转写和时序独立、识别参考隔离、前缀裁剪、两席盲审、分歧裁决、失效拦截与完全未标区间。')
