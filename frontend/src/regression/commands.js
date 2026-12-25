import {app,$,actions,button,link,api,go,toast,modal,dialog,esc,busy,requestId} from '../ui.js'
import {plansPath,runsPath,money,stamp,planFacts,planName} from './shared.js'

function returnTo(path){
 modal.close();go(path)
}
function manual(id,d,pending){
 const command=requestId()
 dialog(pending?'确认本轮执行':'立即运行一次',`<form id="launchRound">
 ${planFacts(d)}
 ${d.external?`<label>本轮预算上限（美元）<input type="number" name="budget" min="${d.estimate}" value="${d.estimate}" max="10000" step="0.000001" required></label>
 <label class="inline"><input type="checkbox" name="authorized" required>已确认本轮材料、发送范围和预算</label>`:'<p class="hint">本轮只在本机处理录音，不发送给外部系统。</p>'}
 <div class="buttons end">${button('close','取消')}<button class="primary">确认执行 ${d.total} 通</button></div></form>`)
 const form=$('#launchRound')
 form.onsubmit=e=>{
  e.preventDefault()
  const data=new FormData(form)
  const body={signature:d.signature,authorized:data.has('authorized'),budget:Number(data.get('budget')||0)}
  busy(e.submitter,async()=>{
   const path=plansPath+'/'+id+'/runs'
   let response
   try{
    response=pending?await api(runsPath+'/'+id+'/confirm',body):
     await api(path,{...body,revision:d.versionNo,requestId:command})
   }catch(e){
    if(pending||(!e.offline&&!(e.status>=500)))throw e
    response=await api(path+'/'+command).catch(()=>null)
    if(!response?.id)throw new Error('暂时无法确认是否已接单。请在本窗口重试或查看运行记录，提交编号 '+command)
   }
   if(form.isConnected)returnTo('regression/run/'+response.id)
  })
 }
}
export function bindPlan(data){
 const {plan:p,open,permit}=data
 const d=p.definition,id=p.id
 const planUrl=plansPath+'/'+id
 const reload=()=>returnTo('regression/plan/'+id)
 const change=state=>{
  const start=state==='ACTIVE'
  dialog(start?'启用回归计划':state==='PAUSED'?'暂停后续计划':'结束回归计划',`<form id="planState">
  <h3>${esc(d.settings.name)}</h3>
  ${start?planFacts(d,data.upcoming)+'<p>启用不会立即执行。定时任务按所列时区运行，服务停止时错过的排期不追补。</p>':
    '<p>'+(state==='ENDED'?'结束后不可恢复。历史任务和报告将保留。':'暂停后不再创建新轮次。已有任务可继续。')+'</p>'}
  ${open&&!start?`<label class="inline"><input name="stop" type="checkbox" ${state==='ENDED'?'required':''}>一并停止未结束轮次，已发送的请求可能计费</label>`:''}
  <div class="buttons end">${button('close','取消')}<button class="primary">确认${start?'启用':state==='PAUSED'?'暂停':'结束'}</button></div></form>`)
  $('#planState').onsubmit=e=>{
   e.preventDefault();const stopOpen=new FormData(e.target).has('stop')
   busy(e.submitter,async()=>{await api(planUrl+'/state',{revision:p.revision,state,stopOpen});reload()})
  }
 }
 actions.regStart=()=>manual(id,{...d,versionNo:p.revision},false)
 actions.regState=change
 actions.regConsent=()=>{
  const t=new Date(Date.now()+86400000*7)
  const value=new Date(t-t.getTimezoneOffset()*60000).toISOString().slice(0,16)
  dialog('授权限定范围内的定时外发',`<form id="regConsent">
   ${planFacts(d,data.upcoming)}
   <label>到期时间（浏览器当地）<input type="datetime-local" name="expires" value="${value}" required></label>
   <label>最多执行轮次<input type="number" name="times" min="1" max="10000" required value="1"></label>
   <div class="grid"><label>每轮上限（美元）<input name="perRun" type="number" required min="${d.estimate}" value="${d.estimate}" max="10000" step="0.000001"></label>
   <label>累计预留上限（美元）<input name="cap" type="number" step="0.000001" min="${d.estimate}" value="${d.estimate}" max="100000000" required></label></div>
   <p>仅对本计划修订生效。预留按轮次累计，停止或未上报费用也不自动返还。新增版本、手工运行和真实外拨仍需单独确认。</p>
   <label class="inline"><input type="checkbox" required name="authorized">允许本计划在以上范围内自动发送录音并产生费用</label>
   <div class="buttons end">${button('close','取消')}<button class="primary">签发限次授权</button></div></form>`,'wide')
  $('#regConsent').onsubmit=e=>{
   e.preventDefault()
   const body=Object.fromEntries(new FormData(e.target))
   busy(e.submitter,async()=>{
    await api(planUrl+'/grant',{revision:p.revision,signature:d.signature,authorized:!!body.authorized,
      expires:new Date(body.expires).getTime(),times:+body.times,perRun:+body.perRun,cap:+body.cap})
    reload()
   })
  }
 }
 actions.regRevoke=async()=>{
  if(!confirm('撤销本次授权？已发送的通话可能产生费用，剩余通话将停止。'))return
  await api(planUrl+'/revoke/'+permit.id,{});reload()
 }
}
export function permitView(data){
 const {plan:p,permit:g,allowGrants}=data
 const d=p.definition
 if(!d.external||p.state==='ENDED'||d.settings.calendar.frequency==='MANUAL')return ''
 if(!app.admin)return '<p>外发任务需管理员确认。</p>'
 const reached=g.id&&(g.expires<=Date.now()||g.used>=g.times||(+g.reserved+ +d.estimate)>+g.cap+1e-7)
 return `<section class="panel pad"><h2>定时外发授权</h2>
 ${g.id?`<p>${!allowGrants?'部署已关闭授权':reached?'已到期或额度不足':'有效'} · 已使用 ${g.used} / ${g.times} 次 · 预留 ${money(g.reserved)} / ${money(g.cap)}</p><p>单轮 ≤ ${money(g.perRun)} · ${stamp(g.expires)} 到期</p>${button('regRevoke','撤销授权',null,'danger')}`:
 `<p>默认逐批确认。${!d.canGrant?'真实外拨或费率上限未知时不能自动外发。':!allowGrants?'部署者未启用周期授权。':p.state!=='ACTIVE'?'启用计划后可设置次数和预算。':'可为当前修订单独设置限额。'}</p>
 ${d.canGrant&&allowGrants&&p.state==='ACTIVE'?button('regConsent','设置限次授权','gear'):''}`}
 </section>`
}
export function bindRound(data){
 const id=data.run.id,url=runsPath+'/'+id
 actions.regConfirm=()=>manual(id,data.definition,true)
 actions.regDismiss=async()=>{
  if(!confirm('确定取消本轮？不会发出新通话。'))return
  await api(url+'/cancel',{});go('regression/run/'+id)
 }
 actions.regRecompute=async()=>{
  const before=data.run.reportNo
  const {version}=await api(url+'/recompute',{})
  go('regression/run/'+id+'~'+version)
  toast(version===before?'证据未变化，保留原报告':'已保存报告修订 '+version+'，未重新发起通话')
 }
 actions.regBaseline=slot=>{
  const [index,key]=slot.split('-')
  history.pushState({regBase:{job:data.tasks[+index].id,slot:key}},'','#regression/baseline/'+data.run.planId)
  go('regression/baseline/'+data.run.planId)
 }
}
