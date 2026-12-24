import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import tone from './tone.cjs'

export const url=process.env.TEST_URL
assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9-]+\/$/.test(url) && !['8761','8769','8080'].includes(new URL(url).port),'请使用隔离测试端口')
export const seed=randomUUID().slice(0,8)
export const get=async path=>{
 const response=await fetch(url+'api/'+path)
 assert.equal(response.status,200,path)
 return response.json()
}
const bootstrap=await get('bootstrap')
export const headers={Origin:new URL(url).origin,'X-Voice-Token':bootstrap.csrf}
export async function post(path,body,status=200){
 const form=body instanceof FormData
 const res=await fetch(url+'api/'+path,{method:'POST',headers:form?headers:{...headers,'Content-Type':'application/json'},body:form?body:JSON.stringify(body)})
 const value=await res.json()
 assert.equal(res.status,status,path+' '+(value.message||''))
 return value
}
export async function waitFor(path,condition,limit=300){
 for(let count=0;count<limit;count++){
  const item=await get(path)
  if(condition(item))return item
  await sleep(150)
 }
 assert.fail('等待超时 '+path)
}
export const complete=id=>waitFor('jobs/'+id,r=>!['QUEUED','RUNNING','STOPPING'].includes(r.status))
export async function sample(fixture=tone()){
 const data=new FormData()
 data.set('title','测试 '+seed);data.set('mode','SINGLE');data.set('expected',seed)
 data.append('files',new Blob([fixture]),'fixture.wav')
 return post('samples',data)
}
export const register=(kind,revision,extra={})=>post('targets',{kind,name:'协议 '+seed,revision,
 config:{silenceMs:200,interruptMs:80,threshold:160,latencyMs:0,reserve:0,...extra}})
export const packet=async input=>({input,signature:(await post('preflight',input)).signature,authorized:true,budget:10,requestId:randomUUID()})
