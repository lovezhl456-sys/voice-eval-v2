import {api,go} from '../../ui.js'

const saved='vl-semantic-sources'
let desk=null
export const request=(path,data)=>api('labels/semantic/'+path,data)
export const key=r=>r.source.pin.key
export const active=r=>['QUEUED','RUNNING'].includes(r.task?.state)
export const approved=r=>r.versions.length>0
export const answerPending=r=>r.source.reply&&!approved(r)
export const risk=r=>r.source.coverage.hints.some(h=>h.region!=='OUTSIDE')
// 只标记证据缺口。首尾均有引用也不表示模型理解正确。
export function gaps(r){
 if(approved(r))return []
 const {source:s,task:t}=r,suggestion=t?.suggestion,why=[]
 if(s.blocked)return [s.blocked]
 if(!suggestion)return t&&['UNKNOWN','INVALID','GUARDED','STALE','BUSY','BUDGET'].includes(t.state)?['未取得可用模型草稿']:[]
 if(suggestion.draft.gap)why.push(suggestion.draft.gap)
 if(suggestion.missing.some(k=>s.reply||k!=='key'))why.push('有必填项或原文引用待补')
 if(s.reply&&s.preview.action==='WAIT'){
  const boundary=s.request.fromMs+s.preview.endMs
  const anchors=Object.values(suggestion.anchors).flat()
  const tail=s.passages.filter(p=>p.startMs>=boundary-120&&p.index!==s.pin.index)
  if(!tail.length)why.push('续说部分缺少完整文字')
  else if(!anchors.some(h=>tail.some(p=>p.index===h.index)))why.push('未引用续说部分，请核实是否漏掉补充条件')
 }
 return why
}
export const fresh=r=>!approved(r)&&!r.source.blocked&&!active(r)&&r.task?.state!=='DONE'
export const caption=r=>r.source.preview.action==='WAIT'&&r.source.reply?'等完再接话':
 ({REPLY:'直接接话',WAIT:'继续听',STOP:'停止播报',CONTINUE:'继续播报'})[r.source.preview.action]
export const labels={BUSY:'并发已满，未发送',BUDGET:'额度检查未通过',QUEUED:'排队中',RUNNING:'生成中',GUARDED:'需人工核对',STALE:'来源已变',UNKNOWN:'回执未知',INVALID:'草稿格式异常',CANCELED:'未发送',DONE:'待人工核准'}
export const seconds=t=>(t/1000).toFixed(3)+' s'
export const dollars=n=>n==null?'费用待核':'$'+(n/1e9).toFixed(5)
export const status=r=>approved(r)?'已核准 v'+r.versions[0].revision:r.source.blocked?'缺选区文字':labels[r.task?.state]||'未起草'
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
