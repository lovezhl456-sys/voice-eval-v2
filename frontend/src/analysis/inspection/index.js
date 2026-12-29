import {manifest} from './provenance/scope.js'
import {outbound} from './provenance/navigation.js'
import {exportProof} from './provenance/ledger.js'
import {app,main,modal,busy,toast,title,empty,button,link,state,go} from '../../ui.js'
import {restoreRow} from '../../shared/position.js'
import {activity} from './data.js'
import {metrics} from './metrics.js'
import {familyStats,drawOne} from './compare.js'
import {option,btn,info} from './format.js'
import {cards,overview,preliminary} from './overview.js'
import {attemptList,diagnosticList} from './ledger.js'
import {records,controls,refilter,resetRange,actionable} from './range/controller.js'
import {download} from './range/records.js'
import {slot} from './range/selection.js'
import {address,current,remember,restore,changeVersion,navigate} from './range/route.js'
import {voice} from './voice.js'
import {verification,coverage,batchLabel} from './verification.js'
import {calibrationPanel} from './calibration.js'
import {openReview} from './review.js'
import {startDialog,pauseTasks} from './queue.js'
import {makeDraft} from './draft.js'
import {showArchive,archiveActions} from './snapshots.js'
import {loadView} from './load.js'

const tabs={overview:'评测概览',voice:'实播复核',diagnosis:'异常诊断',verify:'回归验证',calibrate:'抽样校准',records:'明细与导出'}
let timer,active
export function leaveInsight(){
 if(active?.pairs&&!active.pairs.leave())return false
 clearTimeout(timer);active=null
 return true
}
function shell(ctx){
 const v=ctx.view,{job,history}=v
 const ids=job.plan.targets.map((_,i)=>String.fromCharCode(65+i)).slice(1)
 return title('评测分析','从执行、实播、判断到版本验证，点选指标可查通话和排除原因。',link('report/'+job.id+'/all?vs='+v.candidate,'原报告','jobs')+btn('refresh','刷新','ghost','repeat'))+
  '<div class="ix-picker">'+state(job.status)+'<select aria-label="切换评测批次" id="ixBatch">'+
  (history.batches.some(x=>x.id===job.id)?'':option(job.id,job.title,job.id))+
  history.batches.map(b=>option(b.id,batchLabel(b),job.id)).join('')+'</select>'+
  (ids.length>1?'<select aria-label="对照列" id="ixVersion">'+ids.map(k=>option(k,'A 对 '+k,v.candidate)).join('')+'</select>':'')+'</div>'+
  (history.truncated?info('批次列表或同版记录达到读取上限，不能据此认定整个历史首次结果。','warn'):'')+
  '<div id="ixEvidence"></div><div id="ixCards">'+cards(v,ctx.m)+'</div>'+'<div class="ix-tabs" role="navigation" aria-label="评测分析分区">'+Object.entries(tabs).map(([k,label])=>
   '<button type="button" data-ix="tab:'+k+'"'+(ctx.tab===k?' aria-current="page"':'')+'>'+label+'</button>').join('')+'</div><div id="ixPane"></div>'
}
function syncScope(ctx){
 const facts=ctx.root.querySelector('#ixEvidence')
 if(ctx.manifestSide!==ctx.side||ctx.manifestView!==ctx.view){
  const expanded=facts.querySelector('details')?.open
  facts.innerHTML=manifest(ctx)
  facts.querySelector('details').open=!!expanded
  ctx.manifestSide=ctx.side;ctx.manifestView=ctx.view
 }
 for(const a of ctx.root.querySelectorAll('a[href^="#report/"],a[href^="#compare/"]')){
  if(!a.dataset.destination)a.dataset.destination=a.getAttribute('href').slice(1)
  a.href='#'+outbound(ctx,a.dataset.destination)
 }
}
function draw(ctx,move=false){
 if(!ctx.alive())return
 const v=ctx.view,m=ctx.m
 const pane=ctx.root.querySelector('#ixPane')
 let content
 switch(ctx.tab){
  case 'voice':content=voice(v,m,ctx.step);break
  case 'records':content=ctx.metric==='attempts'?attemptList(familyStats(v))+btn('metric:all','查看全部原始记录'):
   records(ctx);break
  case 'diagnosis':content=diagnosticList(v,ctx.stage);break
  case 'verify':content=verification(ctx)+archiveActions(ctx);break
  case 'calibrate':content=calibrationPanel(v,m,ctx.cal);break
  default:content=(ctx.retryNote?info(ctx.retryNote,'warn'):'')+coverage(ctx)+overview(v,m,ctx.side,ctx.first)
 }
 pane.innerHTML=content
 syncScope(ctx)
 for(const tab of ctx.root.querySelectorAll('.ix-tabs button')){
  if(tab.dataset.ix==='tab:'+ctx.tab)tab.setAttribute('aria-current','page')
  else tab.removeAttribute('aria-current')
 }
 remember(ctx)
 controls(ctx)
 if(move){
  const tab=ctx.root.querySelector('.ix-tabs')
  if(tab.getBoundingClientRect().top<50)tab.scrollIntoView({block:'start'})
  pane.setAttribute('tabindex','-1');pane.focus({preventScroll:true})
 }
}
function poll(ctx){
 if(!ctx.alive())return
 clearTimeout(timer)
 const calls=ctx.view.calls.filter(c=>activity(c).length)
 if(!calls.length)return
 timer=setTimeout(async()=>{
  if(!ctx.alive())return
  if(document.hidden||modal.open){poll(ctx);return}
  try{await ctx.update(calls,false)}
  catch(e){if(ctx.alive()){toast('后台状态更新失败，稍后重试。');poll(ctx)}}
 },2500)
}
function setSide(ctx,version){
 const side=version==='A'?'a':'b'
 if(side!==ctx.side){ctx.side=side;ctx.change='';ctx.life=''}
}
function bind(ctx){
 const root=ctx.root
 root.oninput=e=>{
  if(e.target.id!=='ixSearch')return
  ctx.intent++;ctx.filters.q=e.target.value;refilter(ctx)
 }
 root.onchange=e=>{
  const {id,value}=e.target
  ctx.intent++
  if(id==='ixBatch')go(address(value,'B',ctx.tab))
  if(id==='ixVersion')navigate(ctx,changeVersion(ctx,value))
  if(id==='ixPrior')navigate(ctx,current({...ctx,base:value,prior:null,life:'',change:''}))
  if(id==='ixLaneVersion'){
   const version=value==='b'?ctx.view.candidate:'A'
   setSide(ctx,version)
   if(ctx.filters.side)ctx.filters.side=version
   if(ctx.m[ctx.metric]?.lane)ctx.metric=ctx.metric.slice(0,-1)+version
   resetRange(ctx);draw(ctx)
  }
  if(id==='ixSide'||id==='ixGroup'){
   if(id==='ixSide'&&value){setSide(ctx,value);syncScope(ctx)}
   ctx.filters[id==='ixSide'?'side':'group']=value;refilter(ctx)
  }
 }
 root.onclick=e=>{
  const control=e.target.closest('[data-ix]')
  if(!control||!root.contains(control))return
  const [action,arg,arg2]=control.dataset.ix.split(':')
  busy(control,async()=>{
   if(!ctx.alive()||!control.isConnected)return
   const v=ctx.view,m=ctx.m,f=ctx.filters
   ctx.intent++
   switch(action){
    case 'tab':ctx.tab=arg;break
    case 'metric':ctx.tab='records';ctx.metric=arg;resetRange(ctx,true)
     if(arg!=='all'&&m[arg]&&m[arg].distinct==null)ctx.filters.state='hit'
     if(m[arg]?.lane)setSide(ctx,m[arg].lane)
     break
    case 'attempts':ctx.metric='attempts';ctx.tab='records';resetRange(ctx);break
    case 'reason':
     if(ctx.range?.delta)throw Error('请先核对变化的清单')
     f.reason=arg;refilter(ctx)
     ctx.root.querySelector('[data-ix="reason:'+arg+'"]')?.focus({preventScroll:true})
     return
    case 'behavior':
     ctx.tab='records'
     if(ctx.metric!=='unknown'){
      ctx.metric='unknown';resetRange(ctx);f.page=1;f.state='hit';f.side='';delete f.reason
     }
     break
    case 'pair':{
     const range=actionable(ctx),ticket=ctx.intent
     const {open}=await import('./pairs/session.js')
     if(ctx.alive()&&ticket===ctx.intent&&range===ctx.range)await open(ctx,range,arg,control)
     return
    }
    case 'filter':delete f.reason;f.state=arg;f.page=1;if(!ctx.range?.delta)resetRange(ctx);break
    case 'reset':resetRange(ctx,true);break
    case 'firstPage':f.page=1;break
    case 'rebase':navigate(ctx,current({...ctx,base:'',prior:null,life:'',change:''}));return
    case 'acceptRange':ctx.expected=ctx.range.snapshot;break
    case 'page':f.page=+arg;refilter(ctx,true);return
    case 'step':ctx.step=arg;break
    case 'stage':ctx.stage=arg;break
    case 'change':ctx.change=arg;break
    case 'life':ctx.life=arg;break
    case 'cal':ctx.cal=arg+':'+arg2;break
    case 'download':return download(actionable(ctx),ctx)
    case 'proof':return exportProof(ctx,actionable(ctx))
    case 'draft':return makeDraft(ctx,'picked',actionable(ctx))
    case 'template':return makeDraft(ctx,arg)
    case 'prior':
    case 'call':{
     const [n,k]=arg.split('-')
     const view=action==='prior'?ctx.prior:v
     const c=view.calls.find(x=>x.n===+n&&x.k===k)
     if(c)await openReview(ctx,c,+arg2||c.turns.at(-1)?.turn||1)
     return
    }
    case 'freeze':case 'saved':return showArchive(ctx,action)
    case 'local':return startDialog(ctx,'LOCAL')
    case 'judge':return startDialog(ctx,'JUDGE')
    case 'pause':return pauseTasks(ctx)
    case 'sample':{
     const [group,item]=drawOne(v.turns)
     return openReview(ctx,item.call,item.turn,group)
    }
    case 'refresh':go(current(ctx));return
    default:return
   }
   draw(ctx,['tab','metric','attempts'].includes(action))
   if(action==='cal')root.querySelector('.ix-detail')?.scrollIntoView({block:'nearest'})
  })
 }
}
export async function insight(id,section,rev){
 if(!app.admin){main.innerHTML=empty('评测分析需要管理权限','授权后可查看录音证据及复核意见。',button('unlock','管理授权'));return}
 const [candidate,params]=(section||'B').split('?')
 const ctx={intent:0,alive:()=>rev===app.revision,...restore(params,tabs,history.state,location.hash)}
 main.innerHTML='<p class="loading">核对批次范围、实际投递与本机双轨…</p>'
 if(['overview','verify'].includes(ctx.tab))ctx.showReport=view=>{main.innerHTML=preliminary(view,ctx.side)}
 try{await loadView(ctx,id,candidate||'B',ctx.base)}
 catch(error){
  if(!ctx.alive())return
  if(!id||error.status!==400)throw error
  main.innerHTML=empty('所选批次或版本无法读取',error.message,
   (candidate!=='B'?link(address(id,'B',ctx.tab),'重新查看默认列'):'')+link('jobs','选择批次'))
  return
 }
 if(!ctx.alive())return
 if(ctx.view&&!ctx.view.job.paired&&ctx.side==='b'){
  main.innerHTML=empty('指定的受检侧已不可用','此批次只有 A 版，请确认后切换。',link(address(ctx.view.job.id,'B',ctx.tab),'查看 A 版'))
  return
 }
 if(!ctx.view){main.innerHTML=empty('还没有可分析的固定题集','完成固定题集评测后，可从原报告进入本页。',link('jobs','评测任务','jobs'));return}
 ctx.m=metrics(ctx.view,ctx.prior,ctx.first)
 if(ctx.tab==='records'&&ctx.view.job.paired&&!ctx.invalid){
  const column=ctx.m[ctx.metric]?.lane||ctx.filters.side
  if(['A',ctx.view.candidate].includes(column))setSide(ctx,column)
 }
 ctx.update=async(calls,force=true,kind='',valid=()=>true)=>{
  const intent=ctx.intent
  const canCommit=()=>valid()&&(force||!modal.open&&!ctx.pending&&ctx.intent===intent&&
   !ctx.root.querySelector('input:focus,select:focus,textarea:focus'))
  const changed=await ctx.reload(calls,force,canCommit,kind)
  if(!ctx.alive())return
  if(changed){
   const anchored=ctx.root.querySelector('#ixPane')?.contains(document.activeElement)
   ctx.m=metrics(ctx.view,ctx.prior,ctx.first)
   if(kind)return true
   ctx.root.querySelector('#ixCards').innerHTML=cards(ctx.view,ctx.m)
   draw(ctx)
   if(anchored&&!modal.open)restoreRow(main,false)
  }
  poll(ctx)
 }
 main.innerHTML='<div id="ixRoot" class="ix">'+shell(ctx)+'</div>'
 ctx.root=main.querySelector('#ixRoot')
 active=ctx
 ctx.redraw=()=>{ctx.root.querySelector('#ixCards').innerHTML=cards(ctx.view,ctx.m);draw(ctx);poll(ctx)}
 bind(ctx);draw(ctx);poll(ctx)
 const resume=history.state?.pairReview
 if(resume?.open&&resume.path===location.hash&&ctx.tab==='records'&&ctx.range?.items?.length&&(!ctx.range.delta||resume.pending)){
  const {open}=await import('./pairs/session.js')
  if(ctx.alive())await open(ctx,ctx.range,'resume',null)
 }
}
