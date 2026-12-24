import {app,$,main,modal,actions,esc,icon,empty,button,link,api,go,busy,active,requestId,toast} from './ui.js'
import {home,jobs,jobsRefresh} from './home.js'
import {library,sets,clearLibrary} from './library.js'
import {systems,phone} from './systems.js'
import {plan} from './plan.js'
import {loadReport} from './report.js'
import {archive} from './archive.js'

const routes={home:['总览','home'],new:['新建评测','add'],library:['用例库','library'],jobs:['评测任务','jobs'],sets:['回归集','sets'],targets:['语音系统','target'],phone:['电话接入','phone'],archive:['历史报告','archive']}
const theme=$('#theme')
theme.value=localStorage.getItem('voice-appearance')||'system'
const pref=matchMedia('(prefers-color-scheme: dark)')
function appearance(){document.documentElement.dataset.theme=theme.value==='system'?(pref.matches?'dark':'light'):theme.value;localStorage.setItem('voice-appearance',theme.value)}
theme.onchange=appearance;pref.addEventListener('change',appearance);appearance()
function activity(){
 const count=app.jobs.filter(j=>active(j.status)).length
 $('#active').textContent=count?count+' 个任务进行中':''
 $('#active').hidden=!count
}
function navigation(current){
 const selected=current==='report'?'jobs':routes[current]?current:'archive'
 $('#nav').innerHTML=Object.entries(routes).filter(([k])=>k!=='archive'||app.archives).map(([id,[label,symbol]])=>
 (id==='targets'?'<div class="navGroup">接入与配置</div>':'')+
 '<a href="#'+id+'" '+(selected===id?'aria-current="page"':'')+'>'+icon(symbol,18)+label+(id==='library'&&app.samples.length?'<small>'+app.samples.length+'</small>':'')+'</a>').join('')
 $('#section').textContent=current==='report'?'评测报告':routes[selected][0]
 document.title=$('#section').textContent+' · 语音评测工作台'
 $('#access').textContent=app.admin?'管理权限已启用':'普通访问'
 $('#unlock').hidden=app.admin
 $('#unlock').textContent='管理授权'
 activity()
}
let poll
function schedule(current,id,rev){
 clearTimeout(poll)
 poll=setTimeout(async()=>{
  if(rev!==app.revision)return
  try{
   const list=await api('jobs')
   if(rev!==app.revision)return
   if(modal.open)return
   const old=app.jobs
   const changed=JSON.stringify(list)!==JSON.stringify(old)
   app.jobs=list
   activity()
   if(!changed)return
   if(current==='report'&&JSON.stringify(list.find(x=>x.id===id))!==JSON.stringify(old.find(x=>x.id===id)))await loadReport(id,null,rev,true)
   if(current==='jobs')jobsRefresh()
   if(current==='home')await home(rev)
  }catch{if(rev===app.revision)$('#active').textContent='重新连接中'}
  finally{if(rev===app.revision)schedule(current,id,rev)}
 },app.jobs.some(j=>active(j.status))?750:6500)
}
async function route(){
 const rev=++app.revision
 clearTimeout(poll)
 if(modal.open)modal.close()
 const [key,id,section]=location.hash.slice(1).split('/')
 const path=key||'home'
 try{
  const data=await api('bootstrap')
  if(app.revision!==rev)return
  Object.assign(app,data);navigation(path)
  switch(path){
   case 'home':await home(rev);break
   case 'new':if(!app.samples.length)clearLibrary();plan();break
   case 'targets':systems();break
   case 'library':library(id);break
   case 'jobs':jobs();break
   case 'sets':sets();break
   case 'phone':phone();break
   case 'report':await loadReport(id,section,rev);break
   default:await archive(location.hash.slice(1),rev)
  }
  if(app.revision!==rev)return
  main.focus({preventScroll:true});window.scrollTo(0,0)
  schedule(path,id,rev)
 }catch(error){
  if(app.revision===rev)main.innerHTML=empty('暂时无法打开页面',error.message,button('retry','重试','repeat')+link('home','回到工作台'))
 }
}
actions.retry=route
actions.close=()=>modal.close()
$('#unlock').onclick=()=>actions.unlock()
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
