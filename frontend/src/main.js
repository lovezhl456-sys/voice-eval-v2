import * as work from './workspace/index.js'
import {isProbe} from './workspace/routes.js'
import {showPulse} from './workspace/status.js'
import {validation,leaveValidation} from './lab/validation/index.js'
import {issues} from './trends/issues/index.js'
import {trace,leaveTrace} from './analysis/trace/index.js'
import {endpoint} from './analysis/endpoint/index.js'
import {app,$,main,modal,actions,empty,button,link,api,go,busy,active,requestId,toast} from './ui.js'
import {labels} from './catalog/labels.js'
import {releaseListen} from './labeling/listen.js'
import {leaveSemantic} from './labeling/semantic/selection.js'
import {canLeaveGuide} from './labeling/guide.js'
import {leaveTiming} from './analysis/timing.js'
import {leaveAnswers} from './analysis/answers/desk.js'
import {replay} from './analysis/replay.js'
import {roles} from './lab/roles.js'
import {study} from './lab/study.js'
import {experiment} from './lab/experiment.js'
import {detach,leaveMonitor,canLeaveMonitor} from './lab/monitor.js'
import {home} from './home.js'
import {overview,dashboard,historyPage} from './regression/dashboard.js'
import {editor} from './regression/editor.js'
import {planDetail,runDetail} from './regression/detail.js'
import {jobs,jobsRefresh} from './tasks/feed.js'
import {library,sets,clearLibrary} from './library.js'
import {systems,phone} from './systems.js'
import {plan} from './plan.js'
import {loadReport} from './analysis/report/index.js'
import {listening,leaveListening} from './analysis/listening/index.js'
import {calls,blind} from './analysis/hearing.js'
import {compare} from './analysis/comparison.js'
import {trends} from './trends/index.js'
import {rememberRow,restoreRow,followReturn,attachOrigin} from './shared/position.js'

import {navigation} from './shared/navigation.js'

const theme=$('#theme')
try{theme.value=localStorage.getItem('voice-appearance')||'system'}catch{theme.value='system'}
const pref=matchMedia('(prefers-color-scheme: dark)')
function appearance(){document.documentElement.dataset.theme=theme.value==='system'?(pref.matches?'dark':'light'):theme.value;try{localStorage.setItem('voice-appearance',theme.value)}catch{}}
theme.onchange=appearance;pref.addEventListener('change',appearance);appearance()
function activity(count=Number(app.jobs[0]?.activeCount||0)){
 app.running=count
 $('#active').textContent=count?count+' 个任务进行中':''
 $('#active').hidden=!count
}
let poll,inspection,signingOut=false
function schedule(current,id,rev,prior=null){
 clearTimeout(poll)
 poll=setTimeout(async()=>{
  if(rev!==app.revision)return
  try{
   if(modal.open||document.hidden)return
   const pulse=await api('activity'+(current==='report'?'?job='+encodeURIComponent(id):''))
   if(rev!==app.revision||modal.open)return
   const previous=prior
   if(app.admin&&pulse.admin===false){work.revoke();return route()}
   activity(+pulse.active);showPulse(pulse.probe)
   if(current==='home'&&(!previous||!app.running||pulse.revision!==previous.revision))await overview(rev)
   if(rev!==app.revision||pulse.revision===previous?.revision)return
   if(current==='report'){
    const reference=previous?.current||(app.reportState?.id===id?app.reportState:null)
    const job=pulse.current
    if(job?.id&&(!reference||reference.status!==job.status||reference.done!==job.done))
     await loadReport(id,null,rev,true)
   }else if(current==='jobs'){
    await jobsRefresh()
   }else if(current==='home'){
    const list=await api('tasks?limit=20')
    if(rev!==app.revision)return
    if(JSON.stringify(list)!==JSON.stringify(app.jobs)){app.jobs=list;await home(rev)}
   }
   prior=pulse
  }catch{if(rev===app.revision){$('#active').hidden=false;$('#active').textContent='重新连接中'}}
  finally{if(rev===app.revision)schedule(current,id,rev,prior)}
 },app.running||app.probing?950:5500)
}
async function originalEntry(rev){
 const {archive}=await import('./archive.js')
 if(app.revision===rev)await archive(location.hash.slice(1),rev)
}
async function route(){
 if(!canLeaveMonitor(location.hash)||!leaveSemantic()||inspection?.leaveInsight()===false||!canLeaveGuide()){signingOut=false;work.denied();return}
 if(signingOut){signingOut=false;work.revoke()}
 work.leaving()
 attachOrigin()
 const rev=++app.revision
 leaveTrace()
 leaveListening()
 leaveValidation()
 releaseListen()
 leaveTiming()
 leaveAnswers()
 main.setAttribute('aria-busy','true')
 main.inert=true
 clearTimeout(poll)
 leaveMonitor(location.hash)
 if(!location.hash.startsWith('#study/'))detach()
 if(modal.open)modal.close()
 // 停用旧索引。存量快照仍可通过原始记录链接追溯。
 if(/^#(?:archive|overview)(?:\/|$)/.test(location.hash))history.replaceState(null,'','#home')
 if(location.hash==='#cases')history.replaceState(null,'','#library')
 if(location.hash==='#trends/archive')history.replaceState(null,'','#trends')
 const hash=location.hash.slice(1)||'home'
 const [key,id,section]=(/^(calls|compare)(?:[/?]|$)/.test(hash)?hash.split('?')[0]:hash).split('/')
 const path=key||'home'
 try{
  const data=await api('bootstrap?unified=true&compact=true')
  if(app.revision!==rev)return
  Object.assign(app,data)
  const tab=work.enter(hash,app.admin)
  navigation(tab.path.split('/')[0].split('?')[0]);activity();showPulse(data.probe)
  if(isProbe(path)&&app.admin){
   const {probePage}=await import('./probes/index.js')
   if(app.revision===rev)await probePage(tab,rev)
  }
  else if(isProbe(path)){toast('固定流程拨测需要管理授权，请先验证当前实例的访问权限。');await home(rev)}
  else switch(path){
   case 'home':await home(rev);break
   case 'new':if(!app.samples.length)clearLibrary();plan();break
   case 'models':await roles(rev,id);break
   case 'duplex':await experiment('DUPLEX',id,rev);break
   case 'live':await experiment('MIC',id,rev);break
   case 'hear':await experiment('JUDGE',id,rev);break
   case 'study':await study(id,rev);break
   case 'targets':systems(id);break
   case 'calls':await calls(id,section,rev);break
   case 'blind':await blind(id,section,rev);break
   case 'insight':
    inspection=await import('./analysis/inspection/index.js')
    if(rev===app.revision)await inspection.insight(id,section,rev)
    break
   case 'validation':await validation(id,section,rev);break
   case 'issues':await issues(id,section,rev);break
   case 'trace':await trace(id,section,rev);break
   case 'endpoint':await endpoint(id,rev);break
   case 'trends':await trends(id,section,rev);break
   case 'compare':await compare(id?decodeURIComponent(id):id,rev,section?decodeURIComponent(section):'');break
   case 'labels':await labels(id,section,rev);break
   case 'bench':{
    const {materials}=await import('./catalog/materials.js')
    if(app.revision===rev)await materials(rev)
    break
   }
   case 'library':library(id,section);break
   case 'regression':
    if(id==='report'&&section)await originalEntry(rev)
    else if(id==='history')await historyPage(section,rev)
    else if(id==='plan')await planDetail(section,rev)
    else if(id==='run')await runDetail(section,rev)
    else if(['edit','new','baseline'].includes(id))await editor(id,section,rev)
    else await dashboard(rev)
    break
   case 'jobs':await jobs(id);break
   case 'sets':sets();break
   case 'replay':await replay(id,rev);break
   case 'phone':phone();break
   case 'listen':await listening(id,section,rev);break
   case 'report':await loadReport(id,section,rev);break
   case 'detail':case 'tasks':case 'systems':case 'changes':case 'benchmark':case 'audio':case 'session':
    await originalEntry(rev);break
   default:main.innerHTML=empty('页面不存在','请从左侧菜单选择功能。',link('home','回到工作台'))
  }
  if(app.revision!==rev)return
  main.dataset.route=tab.key==='home'?'home':path;main.inert=false
  const located=restoreRow(main)
  work.mounted(located)
  if(path==='new'&&app.focusPlan){
   app.focusPlan=false
   const control=$('main a[href="#library"]')||$('#selectionTitle')||$('[data-act=retry]')
   control?.focus({preventScroll:true});control?.scrollIntoView({block:'nearest'})
  }
  if(path!=='report'||!id?.startsWith('mr-'))schedule(path,id,rev)
 }catch(error){
  if(app.revision===rev)main.innerHTML=empty('暂时无法打开页面',error.message,button('retry','重试','repeat')+link('home','回到工作台'))
 }finally{if(rev===app.revision){main.inert=false;main.setAttribute('aria-busy','false')}}
}
actions.retry=route
actions.close=()=>modal.close()
$('#unlock').onclick=()=>{
 if(!app.admin)return actions.unlock()
 if(!work.canSignOut())return
 signingOut=true;go('home')
}
document.addEventListener('click',rememberRow,true)
document.addEventListener('focusin',rememberRow)
document.addEventListener('click',event=>{
 if(followReturn(event,work.jumpToOrigin))return
 if(event.target.closest('.skip')){event.preventDefault();main.focus();return}
 if(event.target.closest('[data-import]')){event.preventDefault();go('library/import');return}
 const control=event.target.closest('[data-act]')
 if(control){
  const [name,arg]=control.dataset.act.split(':')
  if(actions[name])busy(control,()=>actions[name](arg,control))
 }
})
document.addEventListener('play',event=>{
 if(event.target.tagName==='AUDIO')document.querySelectorAll('audio').forEach(a=>{if(a!==event.target)a.pause()})
},true)
window.addEventListener('hashchange',route)
route()
