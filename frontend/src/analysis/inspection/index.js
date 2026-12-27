import {app,main,modal,busy,toast,title,empty,button,link,state,go} from '../../ui.js'
import {activity} from './data.js'
import {metrics} from './metrics.js'
import {familyStats,drawOne} from './compare.js'
import {option,btn,info} from './format.js'
import {cards,overview} from './overview.js'
import {ledger,table,selection,pick,download,attemptList,diagnosticList} from './ledger.js'
import {voice} from './voice.js'
import {verification,coverage,batchLabel} from './verification.js'
import {calibrationPanel} from './calibration.js'
import {openReview} from './review.js'
import {startDialog,pauseTasks} from './queue.js'
import {makeDraft} from './draft.js'
import {showArchive,archiveActions} from './snapshots.js'
import {loadView} from './load.js'

const tabs={overview:'评测概览',voice:'实播复核',diagnosis:'异常诊断',verify:'回归验证',calibrate:'抽样校准',records:'明细与导出'}
const clear=()=>({state:'',q:'',group:'',side:'',page:1})
let timer
export function leaveInsight(){clearTimeout(timer)}
const address=(id,vs,tab='overview',params={})=>'insight/'+id+'/'+vs+'?'+new URLSearchParams({tab,...params})
function current(ctx){
 const data={}
 if(ctx.tab==='records'){data.metric=ctx.metric;if(ctx.filters.state)data.state=ctx.filters.state}
 if(ctx.prior&&ctx.explicit)data.base=ctx.prior.job.id
 if(ctx.side==='b')data.side='b'
 if(ctx.tab==='verify'&&ctx.change)data.change=ctx.change
 if(ctx.tab==='diagnosis'&&ctx.stage)data.stage=ctx.stage
 if(ctx.tab==='voice'&&ctx.step)data.step=ctx.step
 return address(ctx.view.job.id,ctx.view.candidate,ctx.tab,data)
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
  cards(v,ctx.m)+'<div class="ix-tabs" role="navigation" aria-label="评测分析分区">'+Object.entries(tabs).map(([k,label])=>
   '<button type="button" data-ix="tab:'+k+'"'+(ctx.tab===k?' aria-current="page"':'')+'>'+label+'</button>').join('')+'</div><div id="ixPane"></div>'
}
function draw(ctx,move=false){
 if(!ctx.alive())return
 const v=ctx.view,m=ctx.m
 const pane=ctx.root.querySelector('#ixPane')
 let content
 switch(ctx.tab){
  case 'voice':content=voice(v,m,ctx.step);break
  case 'records':content=ctx.metric==='attempts'?attemptList(familyStats(v))+btn('metric:all','查看全部原始记录'):
   ledger(v,selection(v,m,ctx.metric),ctx.filters);break
  case 'diagnosis':content=diagnosticList(v,ctx.stage);break
  case 'verify':content=verification(ctx)+archiveActions(v);break
  case 'calibrate':content=calibrationPanel(v,m,ctx.cal);break
  default:content=coverage(ctx)+overview(v,m)
 }
 pane.innerHTML=content
 for(const tab of ctx.root.querySelectorAll('.ix-tabs button')){
  if(tab.dataset.ix==='tab:'+ctx.tab)tab.setAttribute('aria-current','page')
  else tab.removeAttribute('aria-current')
 }
 const path=current(ctx)
 if(location.hash!=='#'+path)history.replaceState(history.state,'','#'+path)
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
function bind(ctx){
 const root=ctx.root
 const onlyTable=()=>{
  const body=root.querySelector('#ixTable')
  if(!body)return
  body.innerHTML=table(selection(ctx.view,ctx.m,ctx.metric),ctx.filters)
 }
 root.oninput=e=>{
  if(e.target.id!=='ixSearch')return
  ctx.filters.q=e.target.value;ctx.filters.page=1;onlyTable()
 }
 root.onchange=e=>{
  const {id,value}=e.target,job=ctx.view.job.id
  const next=(key,v)=>{const url=new URL('#'+current(ctx),location.href);const q=new URLSearchParams(url.hash.split('?')[1]);q.set(key,v);go('insight/'+job+'/'+ctx.view.candidate+'?'+q)}
  if(id==='ixBatch')go(address(value,'B',ctx.tab))
  if(id==='ixVersion')go(address(job,value,ctx.tab))
  if(id==='ixPrior')next('base',value)
  if(id==='ixLaneVersion'){ctx.side=value;ctx.change='';ctx.life='';draw(ctx)}
  if(id==='ixSide'||id==='ixGroup'){
   ctx.filters[id==='ixSide'?'side':'group']=value;ctx.filters.page=1;onlyTable()
  }
 }
 root.onclick=e=>{
  const control=e.target.closest('[data-ix]')
  if(!control||!root.contains(control))return
  const [action,arg,arg2]=control.dataset.ix.split(':')
  busy(control,async()=>{
   const v=ctx.view,m=ctx.m,metric=selection(v,m,ctx.metric),f=ctx.filters
   switch(action){
    case 'tab':ctx.tab=arg;break
    case 'metric':ctx.tab='records';ctx.metric=arg;ctx.filters=clear()
     if(arg!=='all'&&m[arg]?.count)ctx.filters.state='hit'
     break
    case 'attempts':ctx.metric='attempts';ctx.tab='records';break
    case 'filter':f.state=arg;f.page=1;break
    case 'reset':ctx.filters=clear();break
    case 'page':f.page=+arg;onlyTable();root.querySelector('#ixTable').scrollIntoView({block:'start'});return
    case 'step':ctx.step=arg;break
    case 'stage':ctx.stage=arg;break
    case 'change':ctx.change=arg;break
    case 'life':ctx.life=arg;break
    case 'cal':ctx.cal=arg+':'+arg2;break
    case 'download':return download(metric.key,pick(metric,f))
    case 'draft':return makeDraft(ctx,'picked',pick(metric,f))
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
 const q=new URLSearchParams(params)
 const ctx={alive:()=>rev===app.revision,tab:Object.hasOwn(tabs,q.get('tab'))?q.get('tab'):'overview',side:q.get('side')==='b'?'b':'a',
  step:q.get('step')||'',stage:q.get('stage')||'',change:q.get('change')||'',cal:'',metric:q.get('metric')||'all',explicit:q.has('base'),
  filters:{...clear(),state:['hit','out','in'].includes(q.get('state'))?q.get('state'):''}}
 main.innerHTML='<p class="loading">核对批次范围、实际投递与本机双轨…</p>'
 await loadView(ctx,id,candidate||'B',q.get('base'))
 if(!ctx.alive())return
 if(!ctx.view){main.innerHTML=empty('还没有可分析的固定题集','完成固定题集评测后，可从原报告进入本页。',link('jobs','评测任务','jobs'));return}
 ctx.m=metrics(ctx.view)
 ctx.update=async(calls,force=true)=>{
  await ctx.reload(calls,force)
  if(!ctx.alive())return
  ctx.m=metrics(ctx.view)
  if(force||!modal.open&&(!ctx.root.contains(document.activeElement)||!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)))draw(ctx)
  else if(!force&&ctx.tab==='voice'&&(!ctx.view.calls.some(c=>activity(c).length)))draw(ctx)
  poll(ctx)
 }
 main.innerHTML='<div id="ixRoot" class="ix">'+shell(ctx)+'</div>'
 ctx.root=main.querySelector('#ixRoot')
 bind(ctx);draw(ctx);poll(ctx)
}
