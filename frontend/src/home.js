import {app,$,main,actions,esc,title,link,button,icon,active,chip,go,reset,api,requestId,submitTask} from './ui.js'
import {openRecipes} from './tasks/recipes.js'
import {jobTable} from './tasks/feed.js'
import {overview} from './regression/dashboard.js'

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
let recentResult
export async function home(rev){
 const current=app.jobs.filter(j=>active(j.status))
 const paused=Number(app.jobs[0]?.pausedCount||0)
 const recent=app.jobs.filter(j=>!active(j.status)&&j.status!=='PAUSED')
 const last=recent.find(j=>!j.experiment&&j.scope!=='DEMO'&&(j.variants>=2||j.basis))||recent.find(j=>!j.experiment&&(j.variants>=2||j.basis))
 const fresh=!app.jobs.length
 const groups=app.sets.filter(g=>!g.paused&&g.samples.every(id=>app.samples.some(s=>s.id===id))).slice(0,6)
 const quick=groups.length?'<div class="preset"><b>快捷评测</b>'+groups.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':''
 main.innerHTML=fresh?hero()+quick+'<div class="buttons gap">'+link('library/batch','批量导入录音','library')+openRecipes()+(app.archives?link('archive','打开旧版历史报告','archive'):'')+'</div>':
 title('工作台','提交录音、跟踪任务，回到需要复听的那一通。',openRecipes()+link('new','新建评测','add','primary'))+
 quick+(paused?'<div class="panel pad spread"><b>'+paused+' 个任务已暂停</b>'+link('jobs/paused','核对剩余任务','jobs')+'</div>':'')+(current.length?'<section class="panel"><div class="panelHead"><h2>正在进行 '+chip(app.jobs[0]?.activeCount||current.length,'blue')+'</h2>'+link('jobs/ACTIVE','全部进行中','arrow','text')+'</div><div id="currentJobs">'+jobTable(current.slice(0,4))+'</div></section>':'')+
 '<div id="lastComparison"></div>'+
 '<section class="panel"><div class="panelHead"><h2>最近任务</h2>'+link('jobs','查看全部','arrow','text')+'</div>'+
 (recent.length?jobTable(recent.slice(0,5)):'<p class="pad">还没有已完成的任务。你可以先跑一次示例。</p>')+'</section>'+
 '<div class="buttons">'+button('demo','跑一次离线示例','play')+link('library','用自己的录音评测','upload')+link('targets','接入语音系统','target')+'</div>'
 const monitor=document.createElement('div')
 monitor.id='regHome'
 if(fresh)main.append(monitor)
 else $('#lastComparison').before(monitor)
 await overview(rev)
 if(rev!==app.revision||!last||fresh)return
 // 同一次总览停留期间，队列进度变化不重复拉取已结束任务的通话及音频事件。
 if(recentResult?.rev!==rev||recentResult.id!==last.id){
  const detail=await api('jobs/'+last.id)
  if(rev!==app.revision)return
  const reg=detail.rows.filter(row=>row.change==='REGRESSED')
  recentResult={rev,id:detail.id,title:detail.title,scope:detail.scope,count:detail.rows.length,
   reg:reg.length,pending:reg.filter(t=>!t.b?.review).length,fixed:detail.rows.filter(row=>row.change==='FIXED').length}
 }
 const r=recentResult,pending=r.pending
 $('#lastComparison').innerHTML='<section class="panel latest"><div><div class="overline">最近对比 '+(r.scope==='DEMO'?'· 离线示例':'')+'</div><h2>'+esc(r.title)+'</h2><p>'+r.count+' 个题次 · '+r.reg+' 项退步 · '+r.fixed+' 项修复'+(last.variants>2?'（A 对 B）':'')+'</p>'+link('report/'+r.id,'打开报告','arrow','text')+'</div><div class="focus"><strong>'+pending+'</strong> 项退步待复听 '+(pending?link('report/'+r.id+'/pending','逐题复听','ear','primary'):chip('已处理','green'))+'</div></section>'
}
actions.demo=async basis=>{
 const ticket=await submitTask('demo',{requestId:requestId(),basis:basis||''})
 go('report/'+ticket.jobId)
}
actions.own=()=>{reset();go('library/import')}
