import {dialog,modal,watchDialog,busy} from '../../ui.js'
import {keepControl} from '../../workspace/view.js'
import {btn,title,note,pair,boxList,code,esc,stamp,label,badge,idText,ms,post,check,prettyAmount} from '../common.js'
import {openTab,rename} from '../../workspace/index.js'
import {previewCard} from './editor.js'
export {planEditor} from './editor.js'
function frequency(rule){
 const unit=rule.unit==='TIMES'?rule.times.join('、'):'每 '+rule.interval+(rule.unit==='HOURS'?' 小时':' 分钟')
 return unit+' · '+rule.start+'–'+rule.end
}
function configure(ctx,row,action,refresh){
 const {plan:p,preview,blocked}=row
 const {name,limits:l,rule:r,choice}=p.spec,b=p.frozen.binding
 const enable=action==='enable',terminate=action==='terminate'
 const heading=enable?'确认启用定期拨测':terminate?'终止计划':'暂停计划'
 dialog(heading,'<h3>'+esc(name)+' · v'+p.revision+'</h3><p>'+code(b.route.target.uri)+' · '+esc(b.route.target.codec)+' · '+esc(b.route.line.name)+'</p>'+
  '<dl class="p-facts">'+pair('锁定流程',b.title+' v'+choice.flowRevision)+pair('每通主叫',b.frames*20+' ms')+pair('迟到保护',ms(b.route.line.guardMs)+' · 达到上限即停止')+
  pair('许可范围',r.startDate+' 至 '+r.endDate)+pair('频率',frequency(r))+pair('星期',r.days.map(n=>'一二三四五六日'[n-1]).join('、'))+
  pair('每日至多',l.daily+' 通')+pair('累计至多',l.total+' 通')+pair('总预留上限',prettyAmount(l.budgetMicros))+
  pair('每通预留',prettyAmount(choice.reserveMicros))+pair('录音用途',choice.purpose)+pair('授权截止',stamp(l.expiresMs,r.zone))+pair('线路修订',idText(choice.lineRevision))+'</dl>'+
  (enable?previewCard(preview,blocked,r.zone)+check('authorized','我已核对目的地和额度，允许本修订在有效期内自动拨测并留存录音'):
  '<p>阻止后续拨测。'+(terminate?'终止后不能恢复。':'恢复时不补拨。')+'</p>'+check('stop','同时请求结束已在途的这一通'))+
  '<div class="buttons end"><button id="pControl" class="primary">'+heading+'</button></div>','wide')
 const valid=watchDialog()
 modal.querySelector('#pControl').onclick=e=>busy(e.currentTarget,async()=>{
  if(enable&&!modal.querySelector('[name=authorized]').checked)throw Error('请先确认计划授权')
  await post('plans/'+p.id+'/'+action,{revision:p.revision,confirmed:enable,stopCurrent:!!modal.querySelector('[name=stop]')?.checked})
  if(valid()&&ctx.alive()){modal.close();await refresh()}
 })
}
export async function plans(ctx){
 const {body}=ctx
 let list=[],timer,seq=0
 ctx.cleanup(()=>clearTimeout(timer))
 function later(){
  if(ctx.alive()&&list.some(row=>row.plan.state==='ACTIVE'||['QUEUED','RESERVED','SENDING','RUNNING','ARCHIVING'].includes(row.lastSlot)))timer=setTimeout(()=>{
   if(document.hidden||modal.open)later()
   else ctx.run(()=>render(true).catch(e=>{later();throw e}))
  },5000)
 }
 async function render(background=false){
  clearTimeout(timer)
  const n=++seq
  const [result,lines]=await Promise.all([ctx.read('plans'),ctx.read('lines')])
  if(!ctx.alive()||n!==seq)return
  if(background&&(modal.open||JSON.stringify(result)===JSON.stringify(list))){later();return}
  list=result;later()
  const html=title('定期任务','按锁定版本和时段执行。暂停不会自动挂断，错过的时点不补拨。',btn('refresh','刷新','secondary','repeat')+btn('new:probePlan','新建定期任务','primary','add'))+
   (!lines.switches.schedule?note('仅可保存，部署者尚未启用定期外拨。','amber'):'')+
   '<section class="panel"><div class="panelHead"><h2>拨测计划 · '+list.length+'</h2><small>按计划所在时区展示</small></div>'+
   (list.length?boxList(['计划 / 状态','系统与流程','时段与频率','下一可执行点','今日 / 累计','最近通话 / 时点','操作'],list.map(({plan:p,preview,usage,lastResult,lastSlot,quota,blocked},i)=>{
    const {rule:r,limits:l}=p.spec,b=p.frozen.binding,t=b.route.target
    const running=p.state==='ACTIVE',finished=p.state==='TERMINATED'
    return '<tr><td><b>'+esc(p.spec.name)+'</b> · v'+p.revision+'<small>'+badge(p.state)+(running&&quota==='DAILY_FULL'?' '+badge(quota):'')+'</small></td>'+
    '<td>'+esc(t.name)+' v'+t.revision+'<small>'+esc(b.title)+' v'+b.choice.flowRevision+'</small></td>'+
    '<td>'+esc(frequency(r))+'<small>'+esc(r.zone)+'</small></td><td>'+
    (running&&!blocked&&preview.next.length?code(stamp(preview.next[0],r.zone)):'—')+
    '<small>'+esc(p.notice||blocked||preview.notice)+'</small></td><td>'+usage.today+' / '+l.daily+'<small>累计 '+usage.count+' / '+l.total+'</small></td>'+
    '<td>'+label(lastResult)+'<small>时点 · '+label(lastSlot)+'</small></td><td><div class="buttons">'+btn('log:'+p.id,'日志','text')+(!finished?btn('edit:'+i,'修改','text')+
    (running?btn('pause:'+i,'暂停','text'):btn('enable:'+i,p.state==='PAUSED'?'恢复':'启用','text','',blocked||!preview.next.length?'disabled':''))+
    btn('terminate:'+i,'终止','ghost danger'):'')+'</div></td></tr>'
   }).join('')):'<div class="p-empty"><h2>尚未安排定期拨测</h2><p>也可从通话详情复制一份已验证的配置。</p>'+btn('new:probePlan','设置时间和额度')+'</div>')+'</section>'
  keepControl(body,()=>{body.innerHTML=html})
 }
 ctx.action=async(a,i)=>{
  if(a==='refresh')return render()
  const row=list[i]
  if(!row)return
  if(a==='edit')return openTab('probePlan/'+row.plan.id)
  if(['pause','enable','terminate'].includes(a))configure(ctx,row,a,render)
 }
 await render()
}
export async function log(ctx){
 const {body,id,data}=ctx
 data.offset??=0
 let serial=0,timer,previous='',last=0
 ctx.cleanup(()=>{clearTimeout(timer);serial++})
 function schedule(ms){
  if(!ctx.alive())return
  clearTimeout(timer)
  timer=setTimeout(()=>document.hidden?schedule(ms):ctx.run(()=>render(true)),ms)
 }
 async function render(background=false){
  clearTimeout(timer)
  const ticket=++serial
  let result
  try{result=await ctx.read('plans/'+id+'/triggers?offset='+data.offset)}
  catch(e){
   if(ctx.alive()&&serial===ticket){
    ctx.notify('运行日志暂时无法更新。'+(last?'上次更新 '+new Date(last).toLocaleTimeString():''))
    schedule(1200)
   }
   return
  }
  if(!ctx.alive()||serial!==ticket)return
  last=Date.now()
  schedule(result.totals.active?850:2400)
  const key=JSON.stringify(result)
  if(background&&previous===key)return
  previous=key
  const {plan:p,totals:t,entries,rows}=result,zone=p.spec.rule.zone
  rename('日志 · '+p.spec.name)
  const html=title('运行日志 · '+p.spec.name,'时间按 '+zone+' 展示，错过的连续时点合并记录。',btn('go:probePlans','计划列表','ghost','back')+btn('history','本计划通话')+btn('refresh','刷新','secondary','repeat'))+
   '<div class="panel p-stats">'+[['确认发起',t.known,t.due+' 个到期点'],['成功应答',t.connected,t.known+' 通已发起'],['完整送帧',t.complete,t.mediaEnded+' 通媒体终态'],['未发出',t.skipped+t.blocked,'跳过 '+t.skipped+' · 受阻 '+t.blocked]].map(([k,n,h])=>'<button disabled><span>'+k+'</span><b>'+n+'</b><small>'+h+'</small></button>').join('')+'</div>'+
   note(label(p.state)+(p.notice?' · '+p.notice:'')+' · 在途 '+t.active+' · 发出待核 '+t.unknown+' · 跳过、受阻和待核不计为已发出。')+
   '<section class="panel">'+boxList(['时点 / 计划修订','发起 / 延迟','任务状态','呼叫 / 主叫','录音','说明 / 授权修订','操作'],entries.map(e=>
    '<tr><td>'+code(stamp(e.dueMs,zone))+'<small>v'+e.revision+(e.slots>1?' 至 '+stamp(e.lastDueMs,zone)+' · '+e.slots+' 个时点':'')+'</small></td>'+
    '<td>'+code(stamp(e.dialMs,zone))+'<small>'+(e.dialMs?ms(e.dialMs-e.dueMs):'—')+'</small></td><td>'+badge(e.state)+'</td>'+
    '<td>'+label(e.result)+'<small>'+label(e.delivery)+'</small></td><td>'+label(e.recording)+'</td><td>'+esc(e.reason)+'<small>'+idText(e.grantId)+'</small></td>'+
    '<td>'+btn('task:'+e.id,'任务','text')+(e.callId?btn('call:'+e.callId,'通话','text'):'')+'</td></tr>').join(''))+
    (entries.length?'':'<p class="pad">尚无已到期时点。</p>')+'<div class="p-pager spread"><small>'+rows+' 条日志</small><div class="buttons">'+
    btn('prev','上一页','ghost','',data.offset?'':'disabled')+btn('next','下一页','ghost','',data.offset+entries.length<rows?'':'disabled')+'</div></div></section>'
  const table=body.querySelector('[data-scroll]')
  const top=table?.scrollTop||0,left=table?.scrollLeft||0
  keepControl(body,()=>{body.innerHTML=html})
  if(background){
   const next=body.querySelector('[data-scroll]')
   next.scrollTop=top;next.scrollLeft=left
  }
 }
 ctx.action=a=>{
  if(a==='history')return openTab('probes',{fresh:true,data:{filters:{planId:id}}})
  if(a==='next')data.offset+=50
  if(a==='prev')data.offset=Math.max(0,data.offset-50)
  return render()
 }
 await render()
}
