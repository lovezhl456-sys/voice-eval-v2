import assert from 'node:assert/strict'
import {seed,get,post,packet,register,waitFor} from '../support/instance.mjs'
import {trackForm,timingPoint} from '../support/label-fixture.mjs'

export async function extendedReply(){
 const id=(await post('labels/tracks',trackForm('计量合成 '+seed))).ids[0]
 await post('labels/'+id,{version:1,index:0,item:{...timingPoint,tail:'complete'},action:'REPLY'})
 const query={purpose:'timing',entries:[{id,version:2}],captureReply:true}
 const [choice]=await post('labels/batch-cases/preview',query)
 assert.ok(choice?.preview,'合成时序题需要可用预览')
 const [made]=await post('labels/batch-cases',[{id,data:{request:choice.request,signature:choice.preview.signature}}])
 assert.ok(made.sample)
 return made.sample
}
let serial=0
export async function targets(specs){
 const group=++serial
 return Promise.all(specs.map(([kind,source],n)=>register(kind,'合成协议 '+seed+' '+group+'-'+n,{model:'native',answer:source.address})))
}
export async function submit(items,systems,extra={}){
 const plan={title:'采集与播放 '+seed,mode:'DIRECT',samples:items,targets:systems.map(t=>t.id),repeats:1,...extra}
 return (await post('jobs',{...await packet(plan),budget:0},202)).jobId
}
export const finish=(id,wait=400)=>waitFor('jobs/'+id,j=>!['QUEUED','RUNNING','STOPPING'].includes(j.status),wait)
export async function readCall(id){
 const call=await get('calls/'+id)
 const s=call.result.trace?.playout
 assert.ok(s,'缺少本机采集证据')
 return {call,s}
}
