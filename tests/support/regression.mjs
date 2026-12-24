import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {post,get,waitFor} from './instance.mjs'

export const plans='regression-plans'
export const runs='regression-runs'
export async function save(settings,prior){
 const {definition}=await post(plans+'/preview',settings)
 const result=await post(plans,{id:prior?.id,revision:prior?.revision||0,settings,signature:definition.signature})
 assert.equal(result.definition.signature,definition.signature)
 assert.equal(result.state,'DRAFT')
 return result
}
export function submit(plan,changes={}){
 return {requestId:randomUUID(),revision:plan.revision,signature:plan.definition.signature,...changes}
}
export const start=(plan,packet=submit(plan),status=200)=>post(plans+'/'+plan.id+'/runs',packet,status)
export const state=(plan,value,stopOpen=false)=>post(plans+'/'+plan.id+'/state',{revision:plan.revision,state:value,stopOpen})
export const waitRun=id=>waitFor(runs+'/'+id,r=>!['WAITING','RUNNING'].includes(r.run.status))
export const result=(id,n=1)=>get(runs+'/'+id+'/reports/'+n)
export async function finish(id){
 const r=await waitRun(id)
 assert.equal(r.run.status,'FINISHED',r.run.notice)
 assert.equal(r.run.reportNo,1)
 return {run:r,report:await result(id)}
}
