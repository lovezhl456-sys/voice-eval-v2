import assert from 'node:assert/strict'
import {trackForm,timingPoint} from '../support/label-fixture.mjs'
import {get,post,seed} from '../support/instance.mjs'
import {seedRow,path,draft,confirm,item} from './fixture.mjs'

const [ref,train,other,stop]=await Promise.all([seedRow('接话'),seedRow('训练',true),seedRow('变化'),seedRow('停播',false,'STOP')])
const read=entries=>post(path+'read',entries)
const {rows,missing}=await read([ref,train,other,stop])
assert.equal(rows.length,3)
assert.equal(missing.length,1)
assert.equal(missing[0].id,train.id)
const {source}=rows[0],req=confirm(source)
assert.equal(source.reply,true)
assert.equal(source.linked,'')
assert.deepEqual(source.passages.map(p=>p.text),[item.text])
const save=(r,status=200)=>post(path+'publish',r,status)
for(const change of [{heard:false},{confirmed:false},{attempt:1},{reviewer:''},{rubric:1,append:true},{revision:3},
 {pin:{...req.pin,key:'0'.repeat(64)}},{draft:{...draft,gap:'有歧义'}},{draft:{...draft,subject:''}},
 {draft:{...draft,quotes:{...draft.quotes,key:'编造的证据'}}}]){
 await save({...req,...change},400)
}
assert.equal((await get('labels/'+ref.id+'/cases')).length,0)
await post(path+'start',{pins:[req.pin],signature:'无效',consent:false},400)
const [a,b]=await Promise.all([save(req),save(req)])
assert.equal(a.sample,b.sample)
assert.equal([a,b].filter(x=>x.duplicate).length,1)
assert.equal([a,b].filter(x=>!x.reused).length,1)
const row=(await read([ref])).rows[0]
assert.equal(row.source.pin.key,req.pin.key)
assert.equal(row.source.linked,a.sample)
assert.equal(row.active.value.subject,draft.subject)
assert.equal(row.active.value.forbidden,draft.forbidden)
assert.equal(row.active.revision,1)
assert.equal(row.versions.length,1)
assert.equal(row.versions[0].reference.anchors.subject[0].fromMs,1300)
await save({...req,revision:1,rubric:1},400)
await save({...req,revision:1,rubric:0},400)
const v2=await save({...req,revision:1,rubric:1,append:true,draft:{...draft,key:'报周末价格'}})
assert.deepEqual([v2.revision,v2.rubric,v2.reused,v2.sample],[2,2,true,a.sample])
const audit=await get(path+'history/'+req.pin.key)
const original=(await get('labels/by-sample/'+a.sample))[0]
assert.equal(original.semanticKey,req.pin.key)
assert.ok(original.semanticCurrent)
assert.equal((await get('labels/'+ref.id+'/cases'))[0].semanticKey,req.pin.key)
assert.deepEqual(audit.versions.map(x=>x.reference.draft.key),['报周末价格',draft.key])
assert.equal((await get('labels/'+ref.id+'/cases')).length,1)
assert.equal((await get('labels/'+ref.id)).data.version,2)
assert.equal((await get('labels')).find(x=>x.id===ref.id).contentTodo,0)
await post('labels/'+other.id,{version:2,index:0,action:'REPLY',item:{...item,text:'查询新的问题'}})
await save(confirm(rows[1].source),400)
assert.equal((await read([other])).missing.length,1)
const quiet=confirm(rows[2].source)
await save(quiet,400)
const q=await save({...quiet,draft:{...draft,key:'',quotes:{...draft.quotes,key:''}}})
assert.equal(q.rubric,null)
assert.equal((await read([stop])).rows[0].active.revision,0)
console.log('语义转题通过。逐字依据、人工核准、同题修订、回滚、重试幂等、过期拦截、训练隔离和无实答题。')

const waitId=(await post('labels/tracks',trackForm('续说接话 '+seed))).ids[0]
await post('labels/'+waitId,{version:1,index:0,action:'WAIT',untilMs:1300,item:{...timingPoint,text:'查询乙的价格'}})
await post('labels/'+waitId,{version:2,index:1,action:'',item:{...item,text:'只看周末',status:'pending'}})
const waiting=[{id:waitId,version:3}]
const paired=(await read(waiting)).rows[0]
assert.equal(paired.source.reply,false)
assert.equal(paired.alternative.reply,true)
assert.equal(paired.alternative.preview.clip,paired.source.preview.clip)
assert.notEqual(paired.alternative.pin.key,paired.source.pin.key)
const waitingCase=await save(confirm(paired.alternative))
assert.equal(waitingCase.rubric,1)
const after=(await read(waiting)).rows[0]
assert.equal(after.source.pin.key,paired.alternative.pin.key)
assert.equal(after.source.preview.waitMode,'reply')
assert.equal(after.alternative,null)
assert.equal(after.versions[0].reference.anchors.conditions[0].index,1)
console.log('通过等待题选区保留、追加续说后接话要求及逐项证据回读。')
