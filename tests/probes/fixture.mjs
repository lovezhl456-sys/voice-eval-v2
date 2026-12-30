import {randomUUID} from 'node:crypto'
import {post,get,url,seed,waitFor} from '../support/instance.mjs'
import tone from '../support/tone.cjs'
export {get,post,url,seed}
export const read=s=>get('probes/'+s)
export const write=(s,data,status=200)=>post('probes/'+s,data,status)
export async function clip(name,wav=tone(),text=name){
 const f=new FormData()
 f.set('file',new Blob([wav]),'test.wav');f.set('title',name);f.set('text',text);f.set('rights','true')
 return write('clips',f)
}
export const fields=(e,ext='3101',extra={})=>({ip:'127.0.0.1',port:e.port,extension:ext,name:e.name+' '+seed,enabled:true,protocol:'SIP_UDP',codec:'PCMA',...extra})
export const target=(...args)=>write('targets',fields(...args))
export const lock=async draft=>{
 const {digest}=await write('flows/preview',draft)
 const v=await write('flows/publish',{draft,digest,listened:true})
 return v
}
export async function shortFlow(){
 const a=await clip('测试段 '+seed)
 return lock({title:'固定短流程 '+seed,baseRevision:0,steps:[{gapMs:40,clipId:a.id,text:a.text}],tailMs:100,observation:'记录有效声'})
}
export const order=async(t,v,extra={})=>({choice:{targetId:t.id,targetRevision:t.revision,lineRevision:t.lineRevision||(await read('lines')).revision,
  flowId:v.id,flowRevision:v.revision,purpose:'本机隔离回听',reserveMicros:0,...extra},kind:'NOW',zone:'Asia/Shanghai'})
export async function confirm(input){
 const p=await write('preflight',input)
 return {requestKey:randomUUID(),ref:p.ref,confirmed:true,order:input}
}
export const submit=async input=>write('requests',await confirm(input),202)
export async function finish(ticket){
 const r=await waitFor('probes/requests/'+ticket.requestId,r=>!['QUEUED','RESERVED','SENDING','RUNNING','ARCHIVING'].includes(r.state))
 if(!r.callId)throw Error(JSON.stringify(r))
 return read('calls/'+r.callId)
}
export async function track(id,role){
 const response=await fetch(url+'api/probes/calls/'+id+'/tracks/'+role)
 if(!response.ok)throw Error('录音不可读 '+role)
 return Buffer.from(await response.arrayBuffer())
}
