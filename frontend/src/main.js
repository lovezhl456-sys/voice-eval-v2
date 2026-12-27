import {validation,leaveValidation} from './lab/validation/index.js'
import {issues} from './trends/issues/index.js'
import {trace,leaveTrace} from './analysis/trace/index.js'
import {endpoint} from './analysis/endpoint/index.js'
import {app,$,main,modal,actions,esc,icon,empty,button,link,api,go,busy,active,requestId,toast} from './ui.js'
import {labels} from './catalog/labels.js'
import {releaseListen} from './labeling/listen.js'
import {canLeaveGuide} from './labeling/guide.js'
import {leaveTiming} from './analysis/timing.js'
import {leaveAnswers} from './analysis/answers/desk.js'
import {replay} from './analysis/replay.js'
import {roles} from './lab/roles.js'
import {study} from './lab/study.js'
import {experiment} from './lab/experiment.js'
import {detach,leaveMonitor} from './lab/monitor.js'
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
import {materials} from './catalog/materials.js'
import {archive} from './archive.js'
import {rememberRow,restoreRow} from './shared/position.js'

const routes={insight:['评测分析','wave'],validation:['专项验证','check'],issues:['问题追踪','sets'],home:['总览','home'],new:['新建评测','add'],library:['用例库','library'],jobs:['评测任务','jobs'],sets:['回归集','sets'],bench:['公开基准','library'],labels:['语料标注','sets'],compare:['对比与验收','jobs'],calls:['通话记录','ear'],blind:['盲评校准','ear'],duplex:['双 AI 对练','wave'],live:['实时对话','play'],hear:['录音裁判','ear'],study:['对练与裁判报告','jobs'],models:['模型中心','gear'],targets:['语音系统','target'],phone:['电话接入','phone'],replay:['弱网复演','wave'],archive:['历史报告','archive']}
const theme=$('#theme')
theme.value=localStorage.getItem('voice-appearance')||'system'
const pref=matchMedia('(prefers-color-scheme: dark)')
function appearance(){document.documentElement.dataset.theme=theme.value==='system'?(pref.matches?'dark':'light'):theme.value;localStorage.setItem('voice-appearance',theme.value)}
theme.onchange=appearance;pref.addEventListener('change',appearance);appearance()
function activity(count=Number(app.jobs[0]?.activeCount||0)){
 app.running=count
 $('#active').textContent=count?count+' 个任务进行中':''
 $('#active').hidden=!count
}
function navigation(current){
 const selected=['report','regression','listen'].includes(current)?'jobs':current==='trace'?'calls':current==='endpoint'?'labels':current==='trends'?'compare':routes[current]?current:'archive'
 const item=id=>`<a href="#${id}" ${id===selected?'aria-current="page"':''}>${icon(routes[id][1],18)}${routes[id][0]}${id==='library'&&app.samples.length?'<small>'+app.samples.length+'</small>':''}</a>`
 const sections=[
  ['语料与复核',['bench','sets','labels','blind']],
  ['对话与裁判',['duplex','live','hear','study']],
  ['接入与配置',['targets','models','phone','replay']]
 ]
 const nav=$('#nav')
 nav.innerHTML=['home','new','jobs',...(app.admin?['insight']:[]),'compare',...(app.trends?['issues']:[]),'calls',...(app.admin?['validation']:[]),'library',...(app.archives?['archive']:[])].map(item).join('')+
  sections.map(([name,keys])=>{
   const closed=sessionStorage.getItem('nav:'+name)==='closed'&&!keys.includes(selected)
   return `<details ${closed?'':'open'}><summary>${name}</summary>${keys.map(item).join('')}</details>`
  }).join('')
 nav.querySelectorAll('details').forEach(group=>group.ontoggle=()=>{
  sessionStorage.setItem('nav:'+group.querySelector('summary').textContent,group.open?'open':'closed')
 })
 $('#nav a[aria-current]')?.scrollIntoView({block:'nearest'})
 $('#section').textContent=current==='trace'?'全链路时间轴':current==='endpoint'?'判停策略分析':current==='listen'?'同题复听':current==='report'?'评测报告':current==='regression'?'回归计划':current==='trends'?'版本趋势':routes[selected][0]
 document.title=$('#section').textContent+' · 语音评测工作台'
 $('#access').textContent=app.admin?'管理权限已启用':'普通访问'
 $('#unlock').hidden=app.admin
 $('#unlock').textContent='管理授权'
 activity()
}
let poll,inspection
function schedule(current,id,rev,prior=null){
 clearTimeout(poll)
 poll=setTimeout(async()=>{
  if(rev!==app.revision)return
  try{
   if(modal.open||document.hidden)return
   const pulse=await api('activity'+(current==='report'?'?job='+encodeURIComponent(id):''))
   if(rev!==app.revision||modal.open)return
   const previous=prior
   activity(+pulse.active)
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
 },app.running?950:5500)
}
async function route(){
 if(!canLeaveGuide()){history.replaceState(history.state,'','#labels/guide');return}
 const rev=++app.revision
 leaveTrace()
 leaveListening()
 leaveValidation()
 inspection?.leaveInsight()
 releaseListen()
 leaveTiming()
 leaveAnswers()
 main.setAttribute('aria-busy','true')
 main.inert=true
 clearTimeout(poll)
 leaveMonitor(location.hash)
 if(!location.hash.startsWith('#study/'))detach()
 if(modal.open)modal.close()
 const [key,id,section]=location.hash.slice(1).split('/')
 const path=key||'home'
 try{
  const data=await api('bootstrap?unified=true&compact=true')
  if(app.revision!==rev)return
  Object.assign(app,data);navigation(path)
  switch(path){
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
   case 'bench':await materials(rev);break
   case 'library':library(id,section);break
   case 'regression':
    if(id==='history')await historyPage(section,rev)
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
   default:await archive(location.hash.slice(1),rev)
  }
  if(app.revision!==rev)return
  main.dataset.route=path;main.inert=false;restoreRow(main)
  schedule(path,id,rev)
 }catch(error){
  if(app.revision===rev)main.innerHTML=empty('暂时无法打开页面',error.message,button('retry','重试','repeat')+link('home','回到工作台'))
 }finally{if(rev===app.revision){main.inert=false;main.setAttribute('aria-busy','false')}}
}
actions.retry=route
actions.close=()=>modal.close()
$('#unlock').onclick=()=>actions.unlock()
document.addEventListener('click',rememberRow)
document.addEventListener('click',event=>{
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
