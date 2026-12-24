import {app,$,main,actions,esc,title,link,button,empty,state,active,chip,rows,date,routes,go,api,options,busy} from '../ui.js'
import {openRecipes} from './recipes.js'
import {controls} from './controls.js'
import {regTabs} from '../regression/shared.js'

const types={LABEL:'语料预标',DUPLEX:'双 AI 对练',MIC:'实时对话',JUDGE:'录音裁判'}
const scopes={ALL:'全部',ACTIVE:'进行中',FIXED:'固定回放',LIVE:'自然来电',DEMO:'离线示例',...types}
const target=j=>j.scope==='LABEL'?'labels/'+j.annotation:(j.experiment?'study/':'report/')+j.id
export function jobTable(jobs){
 return rows(['任务名称','评测方式','状态','进度','提交时间','操作'],jobs.map(j=>{
  const running=active(j.status)||j.status==='PAUSED'
  const progress=j.scope==='LABEL'?(j.total?j.done+' / '+j.total+' 段':'—'):!j.experiment?j.done+' / '+j.total:j.status==='RUNNING'?(j.mode==='JUDGE'?'评审中':'会话中'):
   j.durationMs!=null?(Number(j.durationMs)/1000).toFixed(1)+' 秒':j.score!=null&&j.score!=='null'?esc(j.score)+' 分':'—'
  return `<tr><td class="name"><a href="#${target(j)}">${esc(j.title)}</a><small class="jobNo">${esc(j.id.slice(-8))}</small>${j.scope==='DEMO'?chip('示例'):''}</td>
   <td>${types[j.mode]||routes[j.mode]}</td><td>${j.scope==='DEMO'&&j.status==='PARTIAL'?chip('示例已完成','green'):state(j.status)}</td>
   <td class="num">${progress}${!j.experiment&&running?`<progress value="${j.done}" max="${j.total}"></progress>`:''}</td><td>${date(j.created)}</td>
   <td><div class="buttons">${link(target(j),running?'看进度':j.scope==='LABEL'?'查看标注':'查看报告',null,'text')}${j.scope==='LABEL'?'':controls(j)}</div></td></tr>`
 }).join(''))
}
const states={'':'全部状态',ISSUE:'需要处理',PAUSED:'已暂停',PAUSING:'本通后暂停',QUEUED:'排队中',RUNNING:'执行中',
 COMPLETED:'已完成',PARTIAL:'部分失败',FAILED:'执行失败',INTERRUPTED:'已中断',CANCELLED:'已停止'}
let view={scope:'ALL',state:'',q:'',offset:0},serial=0

export function jobs(key){
 const prior=window.history.state?.tasks
 const scoped=Object.hasOwn(scopes,key)&&(!types[key]||app.admin)?key:'ALL'
 view=prior?.path===location.hash?{...prior}:{scope:scoped,state:key==='paused'?'PAUSED':'',q:'',offset:0}
 if(!app.admin&&types[view.scope])view.scope='ALL'
 main.innerHTML=title('评测任务','固定录音可在每通之间暂停。关闭麦克风页面会停止采集。',openRecipes()+link('new','新建评测','add','primary'))+
 regTabs('jobs')+'<div class="tabs taskTabs">'+Object.entries(scopes).filter(([k])=>app.admin||!types[k]).map(([v,k])=>button('scope:'+v,k,null,v===view.scope?'selected':'ghost')).join('')+'</div>'+
 '<section class="panel"><form id="taskQuery" class="buttons pad"><input type="search" name="q" placeholder="任务名、编号、系统或版本" maxlength="160" aria-label="查找任务" value="'+esc(view.q)+'">'+
 '<select name="state" aria-label="任务状态">'+options(states,view.state)+'</select><button class="secondary">筛选</button>'+button('allTasks','清空条件',null,'text')+
 '<span class="small" id="jobCount" role="status"></span></form><div id="jobTable"></div></section>'
 const form=$('#taskQuery')
 form.onsubmit=e=>{
  e.preventDefault()
  view.q=form.elements.q.value.trim();view.state=form.elements.state.value;view.offset=0
  if(view.scope==='ACTIVE'&&view.state&&!['PAUSING','QUEUED','RUNNING'].includes(view.state)){
   showScope('ALL');return
  }
  busy(e.submitter,jobsRefresh)
 }
 form.elements.state.onchange=()=>form.requestSubmit()
 return jobsRefresh()
}

export async function jobsRefresh(){
 const token=++serial,rev=app.revision
 const {scope,state,q,offset}=view
 const data=await api('tasks?'+new URLSearchParams({scope,state,q,offset}))
 if(token!==serial||rev!==app.revision||!$('#jobTable'))return
 if(!data.length&&offset){view.offset=0;return jobsRefresh()}
 window.history.replaceState({...window.history.state,tasks:{...view,path:location.hash}},'')
 const n=Number(data[0]?.matched||0)
 $('#jobCount').textContent=n?'共 '+n+' 项 · 第 '+(offset+1)+'–'+Math.min(offset+40,n)+' 项':'共 0 项'
 const hasFilter=state||q||scope!=='ALL'
 $('#jobTable').innerHTML=(n?jobTable(data.slice(0,40)):empty(hasFilter?'没有匹配的任务':'还没有评测任务',
  hasFilter?'调整任务类型、关键字或状态后重试。':'用录音评测自己的系统，也可以先跑一次离线示例。',
  hasFilter?button('allTasks','查看全部任务'):button('demo','跑一次离线示例','play')+link('new','新建评测','add','primary')))+
  (n>40?'<div class="buttons pad">'+(offset?button('jobPage:prev','上一页'):'')+chip('第 '+(offset/40+1)+' / '+Math.ceil(n/40)+' 页')+(data.length>40?button('jobPage:next','下一页'):'')+'</div>':'')
}
actions.jobPage=k=>{view.offset=Math.max(0,view.offset+(k==='next'?40:-40));return jobsRefresh()}
function showScope(key){
 const route=key==='ALL'?'jobs':'jobs/'+key
 if(key==='ACTIVE')view.state=''
 const path='#'+route
 const data={tasks:{...view,scope:key,path,offset:0}}
 if(path!==location.hash)window.history.pushState(data,'',path)
 else window.history.replaceState(data,'')
 go(route)
}
actions.allTasks=()=>{view={q:'',state:''};showScope('ALL')}
actions.scope=showScope
