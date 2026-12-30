import {endpoint,facts} from './endpoint.mjs'
import {target,shortFlow,read,write,submit,order,finish,fields} from './fixture.mjs'
import {createPlan,command,spec,iso} from './schedule-tools.mjs'
import assert from 'node:assert/strict'
const e=await endpoint('调度验证')
try{
 const t=await target(e),v=await shortFlow()
 const input=await spec(t,v)
 input.limits.daily=12
 const test=await write('plans/preview',{spec:input})
 assert.equal(test.slots.next.length,3)
 assert.ok(test.slots.candidates24h>=1439)
 assert.equal(test.slots.max24h,12)
 input.rule.startDate=iso(Date.now()+86400000)
 const {plan:p}=await createPlan(input)
 assert.equal(p.state,'DRAFT')
 await command(p,'enable',{confirmed:false},400)
 const enabled=await command(p,'enable')
 assert.equal(enabled.plan.state,'ACTIVE')
 await command(p,'pause')
 const once=await submit({...await order(t,v),kind:'AT',dueMs:Date.now()+1500})
 const call=await finish(once)
 assert.equal(call.call.result,'COMPLETED')
 console.log('定点一次',call.call.id,call.call.dialMs-call.call.dueMs,facts(e.calls[0]).frames)
 await command(p,'enable')
 await write('targets/'+t.id+'/revisions',{...fields(e,'3301'),baseRevision:1})
 assert.equal((await read('plans')).find(x=>x.plan.id===p.id).plan.state,'REVIEW')
 await command(p,'enable',{},409)
 assert.equal(e.calls.length,1)
 console.log('通过 预览、保存、启用、暂停、指定一次、换址阻断、过期修订。')
}finally{e.close()}
