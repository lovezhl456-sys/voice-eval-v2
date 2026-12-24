import assert from 'node:assert/strict'
import {get,post,complete,seed,sample} from './support/instance.mjs'
import {randomUUID} from 'node:crypto'

const id=(await post('demo',{requestId:randomUUID(),basis:''},202)).jobId
const raw=await complete(id)
const lines=['A','B'].map(slot=>({job:id,slot}))
const request={lines,suite:''}
const c=await post('compare',request)
assert.equal(c.rows.length,24)
assert.equal(c.commonTurns,23)
assert.deepEqual(c.columns.map(k=>k.hit),[22,22])
assert.equal(c.columns[1].regressed,4)
assert.equal(c.columns[1].decision,'仅观察')
const snapshot=await post('decisions',{title:seed,request,revision:c.revision})
const run=raw.rows[0].a.id
const voice=await get('calls/'+run)
assert.ok(voice.caller && voice.assistant && voice.mixed)
const vote={turn:1,reviewer:'听评一',panel:'',verdict:'PASS',grades:{timing:4,natural:3},note:'验证',previous:0,severe:false}
await post('calls/'+run+'/votes',vote)
await post('calls/'+run+'/votes',vote,409)
const latest=(await get('calls/'+run)).history[0]
await post('calls/'+run+'/votes',{...vote,previous:latest.id,note:'改判',verdict:'FAIL',severe:true})
assert.equal((await get('calls/'+run)).history.length,2)
assert.equal((await get('decisions/'+snapshot.id)).columns[0].reviewed,0)
const changed=await post('compare',request)
assert.equal(changed.columns[0].reviewed,1)
assert.equal(changed.columns[0].severe,1)
await post('decisions',{title:seed,request,revision:c.revision},409)
await post('decisions',{title:seed,request},409)
const panel=(await post('blind',{name:seed,runs:[run]})).id
const blind=await get('calls/'+run+'?panel='+panel)
assert.ok(!blind.title && !blind.result && !blind.batch)
for(const [reviewer,verdict] of [['甲','PASS'],['乙','FAIL'],['裁决','PASS']]){
 if(reviewer==='裁决')assert.equal((await get('blind/'+panel)).rows[0].decision,'分歧')
 await post('calls/'+run+'/votes',{...vote,reviewer,verdict,panel})
}
assert.equal((await get('blind/'+panel)).rows[0].decision,'PASS')
const s=await sample()
const group=await post('sets',{name:'回归'+seed,samples:[s.id]})
await post('sets/'+group.id,{version:1,paused:true})
await post('sets/'+group.id,{version:1,paused:false},409)
assert.equal((await get('sets/'+group.id+'/history')).length,2)
console.log('通过：24 组、4 退步、共同 23 轮、快照冻结、听评版本冲突、双人分歧与裁决、回归集修订。')
