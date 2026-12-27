import {app,$,main,actions,esc,title,link,button,icon,active,chip,go,reset,api,requestId,submitTask} from './ui.js'
import {openRecipes} from './tasks/recipes.js'
import {jobTable} from './tasks/feed.js'
import {overview} from './regression/dashboard.js'
import {resumeReview} from './analysis/answers/position.js'

const start=()=>button('demo','跑一次离线示例','play','primary')
function signal(){
 const layer=(variant,x)=>Array.from({length:88},(_,i)=>{
  const a=i-variant*8
  const amp=2+Math.max(0, Math.sin(a/5)*10+Math.cos(a/2.9)*6+10)*(0.36+.64*Math.abs(Math.cos(i*1.4)))
  return '<line x1="'+(16+i*4)+'" x2="'+(16+i*4)+'" y1="'+(x-amp)+'" y2="'+(x+amp)+'" stroke-width="2.4" stroke-linecap="round"/>'
 }).join('')
 return '<svg class="signal" viewBox="0 0 380 160" aria-hidden="true"><rect width="380" height="160" fill="none"/><g stroke="currentColor" opacity=".22"><path d="M15 44H365M15 116H365"/>'+Array.from({length:9},(_,i)=>'<path d="M'+(16+44*i)+' 12v135" stroke-dasharray="2 5"/>').join('')+'</g><g stroke="var(--mint)">'+layer(0,44)+'</g><g stroke="var(--sky)">'+layer(1,116)+'</g><path d="M195 12v132" stroke="currentColor"/><circle cx="195" cy="12" r="4" fill="currentColor"/></svg>'
}
function hero(){
 return '<section class="hero"><div class="heroCopy"><div class="overline">第一次评测</div><h1>同一组录音，听出版本差异</h1><p>先看两个版本在哪些题上退步，再逐题复听，验证修复。</p>'+start()+'<p class="tiny">24 组模拟提示音 · 无需模型和密钥 · 仅作流程演示</p></div>'+signal()+'</section>'+
 '<div class="choices"><a href="#library/import" data-import><span class="emblem">'+icon('upload',21)+'</span><div><h2>用自己的录音评测</h2><p>导入 WAV，先测一个版本或直接对比。</p></div>'+icon('arrow')+'</a>'+
 '<a href="#targets"><span class="emblem">'+icon('target',21)+'</span><div><h2>接入语音系统</h2><p>连接流式语音、整段接口、内置级联或 SIP 分机。</p></div>'+icon('arrow')+'</a></div>'
}
function runningTasks(current){
 if(!current.length)return ''
 const activeTotal=Number(current[0].activeCount||current.length)
 const queued=current.filter(job=>job.status==='QUEUED').length
 const waiting=activeTotal>current.length&&!queued?'排队数待核对':'排队 '+(queued+activeTotal-current.length)+' 项'
 const time=new Date().toLocaleTimeString('zh-CN',{hour12:false})
 return `<section class="panel homeRunning"><div class="panelHead">
 <h2>进行中 ${chip(activeTotal,'blue')}</h2><span class="small">${waiting} · 上次刷新 ${time}</span>
 ${link('jobs/ACTIVE','全部进行中','arrow','text')}</div>
 <div id="currentJobs">${jobTable(current.slice(0,4))}</div></section>`
}
async function inbox(rev){
 const box=$('#labelInbox')
 if(!app.admin||!box)return
 try{
  const {pending,total,timing,convert,content}=await api('labels/work')
  if(rev!==app.revision||!box.isConnected||!total)return
  box.innerHTML=link('labels/timingTodo','待核时序 '+timing,null,'text')+link('labels/convertTodo','待转题 '+convert,null,'text')+
   link('labels/semantic/answer','待核内容 '+content+' 题',null,'text')+(pending?link('labels/pending','全录音待处理 '+pending+' 份',null,'text'):'')
 }catch{/* 统计暂不可用时保留标注入口。 */}
}
function shortcuts(){
 const resume=app.admin&&resumeReview()
 return `<div class="homeActions">
  ${app.admin?'<div>'+link('labels','语料标注','annotate')+'<span class="small" id="labelInbox">复听原声，生成用例</span></div>':''}
  <div>
  ${resume?link(resume.route,'继续复核','ear','primary'):app.admin?link('labels/answers','回答复核','ear'):link('calls','通话记录','ear')}
  <span class="small">${resume?'回到上次的录音和听点':app.admin?'按批次复听实际回答':'按批次或系统查找通话'}</span></div>
  <div>${link('new','新建评测','add',resume?'secondary':'primary')}<span class="small">先核对选题覆盖与费用</span></div></div>`
}
function latest(r){
 const report='report/'+r.id
 const change=r.column
 const detail=change?`行为可比 ${change.compared} / ${r.count} 题次 · 退步 ${change.regressed} · 修复 ${change.fixed} · 不可判 ${change.unjudged}`:
  `${r.count} 个题次 · 请在报告中查看原记录`
 const risk=r.paired&&r.scope==='FIXED'?link(report+'/risk?vs=B','查看内容风险','ear','text'):''
 return `<section class="panel latest"><div><div class="overline">本轮变化 · 最近对比 ${r.scope==='DEMO'?'· 离线示例':''} · A 对 B</div>
  <h2>${esc(r.title)}</h2><p>${detail}</p><small>${r.failed?'候选执行失败 '+r.failed+' 通 · ':''}执行状态与行为判定分开统计</small>
  </div><div class="buttons">${risk}${link(report,'打开报告','arrow')}</div></section>`
}
let recentResult
export async function home(rev){
 const current=app.jobs.filter(j=>active(j.status))
 const paused=Number(app.jobs[0]?.pausedCount||0)
 const recent=app.jobs.filter(j=>!active(j.status)&&j.status!=='PAUSED')
 const paired=recent.filter(j=>!j.experiment&&['COMPLETED','PARTIAL'].includes(j.status)&&(j.variants>=2||j.basis))
 const last=paired.find(j=>j.scope==='FIXED')||paired[0]
 const fresh=!app.jobs.length&&!app.samples.length&&!app.targets.length
 if(fresh){main.innerHTML=hero();return}
 const available=new Set(app.samples.map(s=>s.id))
 const groups=app.sets.filter(g=>!g.paused&&g.samples.every(id=>available.has(id))).slice(0,6)
 const quick=groups.length?'<div class="preset"><b>快捷评测</b>'+groups.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':''
 const focused=main.contains(document.activeElement)?document.activeElement:null
 const restore=focused?.getAttribute('href')||focused?.dataset.act
 main.innerHTML=title('工作台','跟踪任务进度，复听同一组录音的版本差异。',openRecipes())+
 runningTasks(current)+(paused?'<div class="panel pad spread"><b>'+paused+' 个任务已暂停</b>'+link('jobs/paused','核对剩余任务','jobs')+'</div>':'')+
 shortcuts()+'<div id="lastComparison"></div>'+quick+'<div id="regHome"></div>'+
 '<section class="panel"><div class="panelHead"><h2>最近任务</h2>'+link('jobs','查看全部','arrow','text')+'</div>'+
 (recent.length?jobTable(recent.slice(0,5)):'<p class="pad">还没有已结束的任务。你可以先跑一次示例。</p>')+'</section>'+
 '<div class="buttons">'+button('demo','跑一次离线示例','play')+link('library','用自己的录音评测','upload')+link('targets','语音系统','target')+'</div>'
 inbox(rev)
 const host=$('#lastComparison')
 if(last){
  // 只使用服务端已分开的行为统计；切换候选、查阅原判和补跑均从报告进入。
  try{
   if(recentResult?.rev!==rev||recentResult.id!==last.id){
    const detail=await api('jobs/'+last.id+'/brief')
    if(rev!==app.revision||!host.isConnected)return
    recentResult={...detail,rev}
   }
   host.innerHTML=latest(recentResult)
  }catch{
   if(rev!==app.revision||!host.isConnected)return
   host.innerHTML='<p class="hint">最近对比暂时无法读取。'+link('report/'+last.id,'查看报告','arrow','text')+'</p>'
  }
 }
 if(restore&&document.activeElement===document.body){
  const replacement=[...main.querySelectorAll('a[href],[data-act]')].find(el=>(el.getAttribute('href')||el.dataset.act)===restore)
  replacement?.focus({preventScroll:true})
 }
 await overview(rev)
}
actions.demo=async basis=>{
 const ticket=await submitTask('demo',{requestId:requestId(),basis:basis||''})
 go('report/'+ticket.jobId)
}
actions.own=()=>{reset();go('library/import')}
