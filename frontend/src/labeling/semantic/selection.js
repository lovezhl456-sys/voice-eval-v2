import {api,go} from '../../ui.js'

const saved='vl-semantic-sources'
let desk=null
export const request=(path,data)=>api('labels/semantic/'+path,data)
export const watchDesk=ctl=>{desk=ctl}
export function leaveSemantic(){
 if(!desk)return true
 if(!desk.leave()){
  history.replaceState(history.state,'',desk.url)
  return false
 }
 desk.dispose()
 desk=null
 return true
}
export function openSemantic(records){
 const entries=records.map(({id,version})=>({id,version}))
 if(!entries.length||entries.length>100)throw new Error('每次可处理 1 至 100 份已核时序的录音')
 sessionStorage.setItem(saved,JSON.stringify(entries))
 go('labels/semantic/selected')
}
export async function entries(scope){
 if(scope==='selected')return JSON.parse(sessionStorage.getItem(saved)||'[]')
 const items=await api('labels')
 return items.filter(r=>scope&&scope!=='answer'?r.id===scope:r.usable&&r.timed>0).map(({id,version})=>({id,version}))
}
