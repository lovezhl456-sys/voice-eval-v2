import {app,$,main,actions,esc,title,link,button,empty,icon,state,active,chip,rows,date,routes,go,reset,api,requestId} from './ui.js'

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
export function jobTable(jobs){
 return rows(['任务名称','评测方式','状态','已执行','提交时间',''],jobs.map(j=>
 '<tr><td><a class="name" href="#report/'+j.id+'">'+esc(j.title)+'</a>'+(j.scope==='DEMO'?chip('示例'):'')+'</td><td>'+routes[j.mode]+'</td><td>'+(j.scope==='DEMO'&&j.status==='PARTIAL'?chip('示例已完成','green'):state(j.status))+'</td><td class="num">'+j.done+' / '+j.total+'</td><td>'+date(j.created)+'</td><td>'+link('report/'+j.id,active(j.status)?'看进度':'查看',null,'text')+'</td></tr>').join(''))
}
export async function home(rev){
 const current=app.jobs.filter(j=>active(j.status))
 const recent=app.jobs.filter(j=>!active(j.status))
 const last=recent.find(j=>j.scope!=='DEMO'&&(j.variants>=2||j.basis))||recent.find(j=>j.variants>=2||j.basis)
 const fresh=!app.jobs.length
 const groups=app.sets.filter(g=>!g.paused&&g.samples.every(id=>app.samples.some(s=>s.id===id))).slice(0,6)
 const quick=groups.length?'<div class="preset"><b>快捷评测</b>'+groups.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':''
 main.innerHTML=fresh?hero()+quick+(app.archives?link('archive','打开旧版历史报告','archive'):''):
 title('工作台','提交录音、跟踪任务，回到需要复听的那一通。',link('new','新建评测','add','primary'))+
 quick+(current.length?'<section class="panel"><div class="panelHead"><h2>正在进行 '+chip(current.length,'blue')+'</h2>'+link('jobs','全部任务','arrow','text')+'</div><div id="currentJobs">'+jobTable(current.slice(0,4))+'</div></section>':'')+
 '<div id="lastComparison"></div>'+
 '<section class="panel"><div class="panelHead"><h2>最近任务</h2>'+link('jobs','查看全部','arrow','text')+'</div>'+
 (recent.length?jobTable(recent.slice(0,5)):'<p class="pad">还没有已完成的任务。你可以先跑一次示例。</p>')+'</section>'+
 '<div class="buttons">'+button('demo','跑一次离线示例','play')+link('library','用自己的录音评测','upload')+link('targets','接入语音系统','target')+'</div>'
 if(!last||fresh)return
 const r=await api('jobs/'+last.id)
 if(rev!==app.revision)return
 const reg=r.rows.filter(row=>row.change==='REGRESSED'), pending=reg.filter(t=>!t.b?.review)
 const fixed=r.rows.filter(row=>row.change==='FIXED').length
 $('#lastComparison').innerHTML='<section class="panel latest"><div><div class="overline">最近对比 '+(r.scope==='DEMO'?'· 离线示例':'')+'</div><h2>'+esc(r.title)+'</h2><p>'+r.rows.length+' 组输入 · '+reg.length+' 项退步 · '+fixed+' 项修复</p>'+link('report/'+r.id,'打开报告','arrow','text')+'</div><div class="focus"><strong>'+pending.length+'</strong> 项退步待复听 '+(pending.length?link('report/'+r.id+'/pending','逐题复听','ear','primary'):chip('已处理','green'))+'</div></section>'
}
let scope='ALL',offset=0,request=0
export function jobs(){
 main.innerHTML=title('评测任务','离开页面后任务继续执行。电话来电和固定输入分开统计。',link('new','新建评测','add','primary'))+
 '<div class="tabs">'+Object.entries({ALL:'全部',FIXED:'固定回放',LIVE:'自然来电',DEMO:'离线示例'}).map(([v,k])=>button('scope:'+v,k,null,v===scope?'selected':'ghost')).join('')+'</div><section id="jobTable" class="panel"></section>'
 return jobsRefresh()
}
export async function jobsRefresh(){
 const token=++request
 const data=await api('jobs/page?scope='+scope+'&offset='+offset)
 if(token!==request||!$('#jobTable'))return
 $('#jobTable').innerHTML=(data.length?jobTable(data.slice(0,40)):empty('暂无任务','可以用自己的录音评测，也可以跑一次离线示例。',start()))+
 '<div class="buttons pad">'+(offset?button('jobPage:prev','上一页'):'')+(data.length>40?button('jobPage:next','下一页'):'')+'</div>'
}
actions.jobPage=k=>{offset=Math.max(0,offset+(k==='next'?40:-40));return jobsRefresh()}
actions.scope=key=>{scope=key;offset=0;jobs()}
actions.demo=async basis=>{
 const ticket=await api('demo',{requestId:requestId(),basis:basis||''})
 go('report/'+ticket.jobId)
}
actions.own=()=>{reset();go('library/import')}
