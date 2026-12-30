import {requestId,toast} from '../ui.js'
import {btn,title,note,esc,code,field,choose,check,post,pair,pickChoice,destinationOptions,flowOptions,prettyAmount,label,badge,stamp,sec,idText,live,ms} from './common.js'
import {openTab,rename,mark,persist,retarget} from '../workspace/index.js'
import {watchCall} from './records/progress.js'

export function defaults(){
 return {target:'',flow:'',purpose:'语音链路测试与回听',amount:'0',kind:'NOW',zone:'Asia/Shanghai',at:''}
}
export function settings(f,targets,flows){
 return '<div class="p-attach">'+choose('target','拨测地址',destinationOptions(targets),f.target)+btn('new:probeTarget','新增地址','secondary','add')+'</div>'+
 choose('flow','固定流程版本',flowOptions(flows),f.flow)+
 '<div class="p-two">'+field('purpose','录音用途',f.purpose,'maxlength="120"')+field('amount','每通最大预留（美元）',f.amount,'inputmode="decimal"')+'</div>'
}
export function readForm(root,model){
 for(const el of root.querySelectorAll('[name]:not([type=checkbox])'))model[el.name]=el.value
}
export function routeInfo(f,targets,flows,lines){
 const address=targets.find(x=>x.target.id+'/'+x.target.revision===f.target)
 const t=address?.target
 const revision=t?.lineRevision||lines.revision,line=lines.options[revision]
 const v=flows.find(x=>x.id+'/'+x.revision===f.flow)
 return (t?'<h3>'+esc(t.name)+' · v'+t.revision+'</h3>'+code(t.uri):note(f.target?'地址修订已变化，请明确选择新的地址':'请选择已登记的目标','amber'))+
  (address?.blocked?note(address.blocked,'amber'):'')+
  '<dl class="p-facts">'+pair('链路',line?'电话 · '+line.name:'原线路不可用')+pair('线路修订',idText(revision))+pair('编码',t?.codec||'—')+
  pair('媒体 IP',t?.mediaIp||'—')+pair('主叫身份',line?.caller)+pair('应答期限',sec(line?.timeoutMs))+
  pair('锁定版本',v?v.title+' v'+v.revision:'待选')+pair('主叫时长',v?sec(v.frames*20):'—')+
  pair('主叫帧数',v?.frames||'—')+pair('音轨摘要',idText(v?.pcmHash))+
  pair('迟到保护',line?ms(line.guardMs)+' · 达到上限即停止，不补发':'—')+'</dl>'
}
export async function dial(ctx){
 const {body,data}=ctx
 const [targets,flows,lines]=await Promise.all([ctx.read('targets'),ctx.read('flows'),ctx.read('lines')])
 if(!ctx.alive())return
 const f=data.form??={...defaults(),...data.preset}
 const prior=data.preset?.original
 const matches=()=>targets.find(x=>x.target.id+'/'+x.target.revision===f.target)
 const stale=f.target&&!matches()
 if(stale)f.target=''
 let prepared,serial=0,submitting=false
 body.innerHTML=title(prior?'按原配置复测':'发起一通','每次确认只创建一个请求，切换页签和关闭浏览器不影响已受理的通话。')+
 '<div class="p-sheet"><section class="panel pad">'+(prior?note('来源 '+idText(f.sourceCallId)+' · '+prior,'blue'):'')+
 (stale?note('原地址已更改或停用，请显式选择要拨的目标。','amber'):'')+
 (!targets.length?note('请先登记测试地址。'):'')+(!flows.length?note('还没有已锁定的流程。')+btn('new:probeFlow','编排固定流程','text','add'):'')+
 settings(f,targets,flows)+choose('kind','拨出时间',{NOW:'立即一通',AT:'指定时刻一次'},f.kind)+
 '<div class="p-two" data-at>'+field('at','指定本地时刻',f.at,'type="datetime-local" step="1"')+
 field('zone','时区',f.zone)+'</div><div class="buttons end">'+btn('preflight','预检并核对','primary','check')+'</div><div data-approval></div></section>'+
 '<section class="panel pad"><div data-route></div><div data-steps></div>'+note('实际费用取决于线路，未接入话费回执。预留用来限制授权额度。')+'</section></div>'
 function update(){
  serial++;prepared=null
  body.querySelector('[data-at]').hidden=f.kind!=='AT'
  body.querySelector('[data-approval]').replaceChildren()
  body.querySelector('[data-route]').innerHTML=routeInfo(f,targets,flows,lines)+
   (!lines.switches.manual||f.kind==='AT'&&!lines.switches.schedule?note('此实例尚未启用所选外拨能力。','amber'):'')
  const key=f.flow,ticket=serial
  const steps=body.querySelector('[data-steps]')
  steps.replaceChildren()
  if(key){
   const [id,rev]=key.split('/')
   ctx.read('flows/'+id+'/revisions/'+rev).then(v=>{
    if(!ctx.alive()||ticket!==serial)return
    steps.innerHTML=v.manifest.segments.filter(s=>s.type==='PLAY').map(s=>
     '<div class="p-line">'+code(sec(s.from*20))+'<span>'+esc(s.clip.text||s.clip.title)+'</span></div>').join('')+
      '<div class="p-line">'+code(sec(v.manifest.frames*20))+'请求挂断</div>'
   }).catch(e=>{if(ticket===serial)ctx.notify(e.message)})
  }
 }
 body.oninput=e=>{
  if(e.target.type==='checkbox')return
  const prev=f.flow
  readForm(body,f);ctx.dirty(true)
  if(prev!==f.flow||['kind','target'].includes(e.target.name))update()
  else{prepared=null;serial++;body.querySelector('[data-approval]').replaceChildren()}
 }
 ctx.action=async(action,_,b)=>{
  if(submitting)return
  if(action==='preflight'){
   const version=++serial
   readForm(body,f)
   const order={choice:pickChoice(f,lines,targets),kind:f.kind,dueMs:null,zone:f.zone}
   if(f.kind==='AT'){
    const time=await post('plans/instant',{zone:f.zone,local:f.at})
    order.dueMs=time.ms
   }
   const preview=await post('preflight',order)
   if(!ctx.alive()||version!==serial)return
   prepared={requestKey:requestId(),ref:preview.ref,confirmed:true,order}
   const bind=preview.binding
   const approval=body.querySelector('[data-approval]')
   approval.innerHTML=note(bind.route.target.uri+' · '+bind.route.line.name+' · 主叫 '+bind.route.line.caller+' · '+bind.route.target.codec+' · '+bind.title+' v'+bind.choice.flowRevision+
    ' · '+sec(bind.frames*20)+' · 迟到保护 '+ms(bind.route.line.guardMs)+' · '+(order.dueMs?stamp(order.dueMs,order.zone)+' '+order.zone:'立即')+' · 预留 '+prettyAmount(bind.choice.reserveMicros),'blue')+
    preview.changes.map(x=>note(x,'amber')).join('')+check('confirmed','我已核对目的地、版本、费用，有权发送该音频并保存双轨录音')+
    '<div class="buttons end"><small>确认有效至 '+stamp(preview.expiresMs).slice(11)+'</small>'+btn('submit',f.kind==='AT'?'确认定点一次':'确认拨出一通','primary','phone')+'</div>'
   approval.scrollIntoView({block:'nearest'})
  }
  if(action==='submit'){
   if(!prepared||!body.querySelector('[name=confirmed]')?.checked)throw Error('请先确认本次拨测授权')
   const command=prepared
   let ticket
   submitting=true
   body.inert=true
   try{ticket=await post('requests',command)}
   catch(e){
    if(!e.offline&&e.status<500)throw e
    ticket=await ctx.read('requests?key='+encodeURIComponent(command.requestKey)).catch(()=>null)
    if(!ticket)throw Error('受理结果待核。请查询执行监测，留在本页可用原请求号重试。')
   }
   finally{submitting=false;body.inert=false}
   mark(false,ctx.tab)
   ctx.tab.data={};retarget('probeTask/'+ticket.requestId,ctx.tab);rename('拨测 '+idText(ticket.requestId),ctx.tab)
   if(ctx.alive())window.dispatchEvent(new Event('hashchange'))
   else toast('已受理拨测 '+idText(ticket.requestId))
  }
 }
 update()
}

export async function task(ctx){
 const {id,body}=ctx
 if(id)rename('执行 '+idText(id))
 let timer,stopWatch,detailId
 ctx.cleanup(()=>{clearTimeout(timer);stopWatch?.()})
 body.innerHTML=title('执行监测','当前状态来自后台。收起只离开本页，停止请求单独处理。',btn('go:probes','收起','secondary','back'))+
  '<div data-queue></div><div data-live></div><div data-last class="small" role="status"></div>'
 const queue=body.querySelector('[data-queue]'),last=body.querySelector('[data-last]')
 const card=t=>'<div class="p-job"><div><b>'+esc(t.name)+' · '+esc(t.flow)+' v'+t.revision+'</b> '+badge(t.state)+
  '<p>'+code(t.uri)+' · '+label(t.kind)+' · '+stamp(t.dueMs)+' · '+code(idText(t.requestId))+'</p>'+
  (t.reason?'<small>'+esc(t.reason)+'</small>':'')+(t.state==='QUEUED'?'<small>　最晚启动 '+stamp(t.latestMs)+'</small>':'')+'</div>'+
  '<div class="buttons">'+(!id?btn('task:'+t.requestId,'查看进度','text'):'')+
  (t.callId?btn('call:'+t.callId,'通话详情','text'):'')+
  (live(t)&&t.state!=='ARCHIVING'?t.stopRequested?badge('STOPPING'):btn('stop:'+t.requestId,t.state==='QUEUED'?'撤销请求':'停止本通','danger'):'')+'</div></div>'
 let seq=0
 async function update(){
  const version=++seq
  clearTimeout(timer)
  let refresh=true
  try{
   const result=await ctx.read(id?'requests/'+id:'requests')
   if(!ctx.alive()||version!==seq)return
   const rows=id?[result]:result
   const html='<section class="panel pad">'+(rows.map(card).join('')||'<p>暂无拨测请求。</p>')+'</section>'
   if(html!==queue.dataset.last){queue.innerHTML=html;queue.dataset.last=html}
   refresh=!id||live(result)
   last.textContent='上次读取 '+stamp(Date.now())+' · 北京时间'
   if(id&&result.callId&&!detailId){
    detailId=result.callId
    stopWatch=watchCall(ctx,body.querySelector('[data-live]'),detailId)
   }
  }catch(e){if(ctx.alive())last.textContent='连接中断，数据可能陈旧。'+last.textContent.slice(-37)}
  finally{if(ctx.alive()&&version===seq&&refresh)timer=setTimeout(update,1000)}
 }
 ctx.action=async(a,rid)=>{
  if(a!=='stop')return
  await post('requests/'+rid+'/stop')
  if(ctx.alive())await update()
 }
 await update()
}
