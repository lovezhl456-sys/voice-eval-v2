import {planStorage} from './workspace/storage.js'
import {createDraftStore} from './planning/draft-store.js'
const icons={
 annotate:'M3 7v10 M7 4v16 M11 9v6 M15 6v6 M19 3v6 M13 21l1-3 6-6 2 2-6 6z',
 home:'M3 4h7v7H3z M14 4h7v4h-7z M14 12h7v8h-7z M3 15h7v5H3z',
 add:'M12 5v14M5 12h14', arrow:'M4 12h15m-6-6 6 6-6 6',
 play:'M7 4v16l13-8z', back:'M20 12H5m6 6-6-6 6-6',
 library:'M3 4h4v16H3z M10 4h3v16h-3z M16 5l3-1 3 15-3 1z',
 jobs:'M6 5H4v16h16V5h-2 M8 3h8v4H8z M8 11h8 M8 15h5',
 sets:'M12 3 2 8l10 5 10-5z M3 12l9 4.5 9-4.5 M3 16l9 4.5 9-4.5',
 phone:'M6 3h3l1 5-2 2q1 4 6 6l2-2 5 1v4q0 3-5 2C9 19 5 15 3 8Q2 3 6 3Z',
 target:'M3 4h18v6H3z M3 14h18v6H3z M7 7h1 M7 17h1',
 archive:'M4 8v12h16V8 M3 4h18v4H3z M9 12h6',
 upload:'M12 16V3m-5 5 5-5 5 5 M4 14v6h16v-6',
 wave:'M3 10v4 M7 6v12 M11 3v18 M15 8v8 M19 5v14 M23 11v2',
 close:'M6 6l12 12M18 6 6 18', check:'m4 12 5 5L20 6',
 gear:'M4 6h9m4 0h3M4 12h2m4 0h10M4 18h11m4 0h1 M13 4h4v4h-4zM6 10h4v4H6zM15 16h4v4h-4z',
 repeat:'M4 10a8 8 0 1 1 1 7M4 4v6h6',
 ear:'M3 15v-3a9 9 0 0 1 18 0v3 M3 13h4v7H5a2 2 0 0 1-2-2z M21 13h-4v7h2a2 2 0 0 0 2-2z'
}
export const icon=(key,size=17)=>'<svg class="ico" aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>'
export const $=s=>document.querySelector(s), main=$('main'), modal=$('dialog')
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const title=(h,detail='',buttons='')=>'<div class="title"><div><h1>'+esc(h)+'</h1><p>'+esc(detail)+'</p></div><div class="buttons">'+buttons+'</div></div>'
export const link=(route,label,i,style='secondary')=>'<a class="btn '+style+'" href="#'+esc(route)+'">'+(i?icon(i):'')+esc(label)+'</a>'
export const button=(key,label,i,style='secondary')=>'<button type="button" data-act="'+esc(key)+'" class="'+style+'">'+(i?icon(i):'')+esc(label)+'</button>'
export const empty=(h,p,actions='')=>'<section class="panel empty"><span class="emblem">'+icon('wave',24)+'</span><h2>'+esc(h)+'</h2><p>'+esc(p)+'</p><div class="buttons">'+actions+'</div></section>'
export const millis=n=>n==null?'—':Math.round(n)+' ms'
export const date=s=>new Date(s).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export const modes={SINGLE:'单轮',MULTI:'多轮',BARGE:'中途插话',BACKCHANNEL:'附和',HOLD:'应保持沉默',DEMO:'离线示例',LIVE:'自然来电'}
export const routes={DIRECT:'直接回放',PHONE:'SIP · PCMU',PCMA:'SIP · PCMA',INBOUND:'电话呼入',DEMO:'离线示例'}
export const connectors={LOCAL_ASR:'本机原话识别',ECHO:'本机回声',WAV:'整段 WAV 接口',STREAM:'流式语音接口',CASCADE:'识别、回答、合成',FISH:'Fish / AmphionLive',SIP:'SIP 测试分机'}
export const outcomes={PASS:'规则通过',TIMELY:'时序通过',LATE:'首声过慢',ERROR:'执行失败',WRONG:'内容不符',SILENT:'缺少回应',MISSED:'停声过慢',EARLY:'抢答',MISSTOP:'附和误停',REVIEW:'需复听',NO_OVERLAP:'未形成重叠'}
export const statuses={QUEUED:'排队中',RUNNING:'执行中',COMPLETED:'已完成',PARTIAL:'部分失败',FAILED:'执行失败',CANCELLED:'已停止',INTERRUPTED:'已中断',STOPPING:'停止中',PAUSING:'本通后暂停',PAUSED:'已暂停',DONE:'完成'}
export const active=s=>['QUEUED','RUNNING','STOPPING','PAUSING'].includes(s)
export const chip=(label,type='')=>'<span class="chip '+type+'">'+esc(label)+'</span>'
export const state=s=>chip(statuses[s]??s,active(s)?'blue':['COMPLETED','DONE'].includes(s)?'green':['FAILED','PARTIAL','INTERRUPTED','PAUSED'].includes(s)?'amber':'')
export const player=(id,name='录音')=>id?'<audio aria-label="'+esc(name)+'" src="./api/audio/'+esc(id)+'" controls preload="none"></audio>':'<span class="small">无可用录音</span>'
let timer,returnFocus,invoker,dialogRevision=0
export function toast(msg){
 clearTimeout(timer);$('#toast').textContent=msg;$('#toast').hidden=false
 timer=setTimeout(()=>$('#toast').hidden=true,3600)
}
// 原生 close 事件比 open 状态变化晚。不能用残留在 DOM 的旧标题判断当前弹窗。
export function watchDialog(){
 const version=dialogRevision,open=modal.open
 return ()=>version===dialogRevision&&open===modal.open
}
export function dialog(h,content,css=''){
 dialogRevision++
 modal.className=css
 modal.innerHTML='<div class="dhead"><h2 id="dlg-title">'+esc(h)+'</h2>'+button('close','关闭','close','ghost')+'</div>'+content+'<p id="error" role="alert" hidden></p>'
 if(!modal.open){
  returnFocus=invoker?.isConnected?invoker:document.activeElement
  modal.showModal()
 }
 modal.querySelector('[autofocus]')?.focus()
}
modal.addEventListener('close',()=>{
 if(modal.open)return
 modal.replaceChildren()
 const control=returnFocus
 returnFocus=null
 // close 事件晚于原生焦点恢复。用户已移到新题或新控件时，不抢回旧按钮。
 const active=document.activeElement
 if(active&&active!==document.body&&active!==document.documentElement)return
 if(control?.isConnected&&!main.inert&&!control.disabled)control.focus({preventScroll:true})
})
export function fail(e){
 const error=$('#error')
 if(modal.open && error){error.textContent=e.message;error.hidden=false;error.scrollIntoView({block:'nearest'})}
 else toast(e.message)
}
export function busy(control,task){
 if(control?.disabled)return
 if(control){
  if(!modal.open)invoker=control
  control.disabled=true
 }
 return Promise.resolve().then(task).catch(fail).finally(()=>{
  if(invoker===control)invoker=null
  if(control)control.disabled=control.dataset?.planBlocked==='true'
 })
}
export const go=path=>{if(location.hash==='#'+path)window.dispatchEvent(new Event('hashchange'));else location.hash=path}
export const app={jobs:[],samples:[],targets:[],sets:[],revision:0}
let planId='primary'
export let plans=createDraftStore(planStorage(planId)),draft=plans.draft,save=plans.save
export function selectPlan(id){
 if(id===planId)return
 planId=id
 plans=createDraftStore(planStorage(id));draft=plans.draft;save=plans.save
}
let admin=''
export function access(value){admin=value}
export const manualAccess=()=>!!admin
export async function exampleAudio(hash,signal){
 if(!/^[0-9a-f]{64}$/.test(hash))throw new Error('实录声道无效')
 const response=await fetch('./api/answers/examples/audio/'+hash,{signal,cache:'no-store',headers:admin?{'X-Voice-Admin':admin}:{}})
 if(!response.ok)throw new Error('实录声道不可用，请核对清单、挂载和管理权限')
 return response.blob()
}
export async function mediaAudio(id,channel,signal){
 if(!/^[0-9a-f]{32}$/.test(id)||!['caller','assistant','mixed'].includes(channel))throw new Error('合成轨道无效')
 const res=await fetch('./api/media/runs/'+id+'/track?channel='+channel,{signal,cache:'no-store',headers:admin?{'X-Voice-Admin':admin}:{}})
 if(!res.ok)throw new Error((await res.json()).message||'未找到已保存的原轨')
 return res.blob()
}
export async function apiFile(path,name){
 const headers={'X-Voice-Token':app.csrf}
 if(admin)headers['X-Voice-Admin']=admin
 const response=await fetch('./api/'+path,{method:'POST',headers})
 if(!response.ok)throw new Error((await response.json()).message||'导出失败')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(await response.blob());a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
export async function api(url,data,{signal,blob=false}={}){
 const headers={}
 if(admin)headers['X-Voice-Admin']=admin
 const opts={headers,cache:'no-store',signal}
 if(data!==undefined){
  opts.method='POST';headers['X-Voice-Token']=app.csrf
  if(data instanceof FormData)opts.body=data
  else {headers['Content-Type']='application/json';opts.body=JSON.stringify(data)}
 }
 let response
 try{response=await fetch('./api/'+url,opts)}
 catch{throw Object.assign(new Error('连接中断，请检查本机服务后重试。'),{offline:true})}
 if(blob&&response.ok)return response.blob()
 const json=await response.json().catch(()=>({}))
 if(!response.ok)throw Object.assign(new Error(json.message||'请求未完成，请刷新后再试（HTTP '+response.status+'）'),{status:response.status})
 return json
}
// 接单后丢失响应时只查询原提交号，避免重复执行或重复授权。
export async function submitTask(path,data){
 try{return await api(path,data)}
 catch(error){
  if(!error.offline && !(error.status>=500))throw error
  toast('未收到提交结果，正在查询原任务…')
  const experiment=path==='lab/jobs'
  const ticket=await api('tasks/lookup',{experiment,requestId:data.requestId}).catch(()=>null)
  if(ticket?.id)return experiment?ticket:{jobId:ticket.id}
  throw new Error('暂时无法确认是否已接单。请先查看评测任务，或在此窗口用原提交号重试。')
 }
}
export function options(obj,v){return Object.entries(obj).map(([key,label])=>'<option value="'+esc(key)+'" '+(key===v?'selected':'')+'>'+esc(label)+'</option>').join('')}
export function rows(header,html,cls=''){return '<div class="table-wrap '+cls+'"><table><thead><tr>'+header.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+html+'</tbody></table></div>'}
export const actions={}
export function requestId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')}
