import {app,main,$,api,button,link,title,options,rows,empty,esc,chip,state,actions,go,modal,dialog,busy,toast} from '../ui.js'
import {plansPath,runsPath,badge,regTabs,cycle,stamp,planName,runName,tasksLink,createLink,origin,money} from './shared.js'

actions.regRefresh=()=>go(location.hash.slice(1))
const refresh=()=>button('regRefresh','刷新','repeat','text')
export function regTable(list){
 return rows(['名称与修订','触发','进度','状态与信号','时间',''],list.map(x=>`<tr>
  <td class="name"><a href="#regression/run/${x.id}">${esc(x.name)}</a><small>　r${x.revision}</small></td>
  <td>${origin[x.origin]}</td><td>${x.status==='FINISHED'||x.status==='RUNNING'?x.done+' / '+x.total:'—'}</td>
  <td>${badge(+x.paused?'已暂停':x.signal||runName[x.status])}${+x.manual?'<p>'+x.manual+' 项听评需核对</p>':''}
  ${x.notice?'<p>'+esc(x.notice)+'</p>':''}</td><td>${stamp(x.due||x.created)}</td>
  <td>${tasksLink(x.id)}</td></tr>`).join(''),'regTable')
}
const counters=r=>`<div class="regNumbers">
 ${[['回归计划',r.plans,'regression'],['执行中',r.counts.running,'regression/history/RUNNING'],['待确认',r.counts.waiting,'regression/history/WAITING'],
 ['异常轮次',r.counts.issues,'regression/history/ISSUE'],['需复听',r.counts.reviews,'regression/history/REVIEW']].map(([label,n,path])=>
 `<a href="#${path}"><span>${label}</span><strong>${n}</strong></a>`).join('')}</div>`
function upcoming(data){
 return data.upcoming.length?'<div class="regUpcoming"><b>即将运行</b>'+data.upcoming.map(p=>
  link('regression/plan/'+p.id,p.name+' · '+stamp(p.nextDue,p.zone)+' '+p.zone,null,'text')).join('')+'</div>':''
}
const streaks=data=>data.streaks.map(x=>link('regression/plan/'+x.planId,x.name+' · 连续 '+x.streak+' 轮异常',null,'text danger')).join('')
export async function overview(rev){
 const host=$('#regHome')
 if(!host)return
 const data=await api(plansPath+'/overview')
 if(app.revision!==rev||!host.isConnected)return
 const latest=data.recent[0]
 const html=data.plans?`<section class="panel pad"><div class="spread"><h2>回归监控</h2>${link('regression','全部计划','arrow','text')}</div>
  ${counters(data)}${upcoming(data)}${streaks(data)}
  ${latest?'<div class="spread"><p>最近一轮 · '+esc(latest.name)+'　'+badge(latest.signal||runName[latest.status])+'</p>'+tasksLink(latest.id)+'</div>':''}</section>`:
  `<div class="regHomeIntro"><div><b>持续检查同一批录音</b><p>保存基线后可按计划复测，查看版本变化。</p></div>
  <div class="buttons">${link('regression','回归计划','repeat')+(app.trends?link('trends','版本趋势','jobs'):'')}</div></div>`
 if(host.dataset.last!==html){host.dataset.last=html;host.innerHTML=html}
}

export async function dashboard(rev){
 const [data,items]=await Promise.all([api(plansPath+'/overview'),api(plansPath)])
 if(app.revision!==rev)return
 main.innerHTML=title('回归计划','按相同题目和原始遍次检查版本变化。',refresh()+(app.trends?link('trends','版本趋势','jobs'):'')+createLink())+
  regTabs('regression')+(!data.enabled?'<p class="hint">调度已关闭，保留原轮次和报告。</p>':'')+
  (items.length?`<section class="panel pad">${counters(data)}${upcoming(data)}${streaks(data)}</section>
   <section class="panel"><div class="panelHead"><h2>我的计划</h2>
   <div class="buttons"><input id="regQuery" type="search" aria-label="查找回归计划" placeholder="计划名或基线">
   <select id="regStatus" aria-label="计划状态">${options({'':'全部状态',...planName},'')}</select></div></div><div id="regPlans"></div></section>
   <section class="panel"><div class="panelHead"><h2>最近运行</h2>${link('regression/history','全部记录','arrow','text')}</div>
   ${data.recent.length?regTable(data.recent):'<p class="pad">尚无运行记录。</p>'}</section>`:
  `<section class="panel pad regWelcome"><div class="overline">首次回归</div><h2>先留一版结果，再让每次改动有据可查</h2>
   <div class="regSteps">${[['固定录音','从题集或方案开始，保留题序与遍数。'],['确认基线','已有完成的报告可直接选用，未采集时先跑一版。'],['看变化','每轮结束自动比对，点开异常项就能复听。']].map(([k,t],i)=>`<div><span>${i+1}</span><h3>${k}</h3><p>${t}</p></div>`).join('')}</div>
   <div class="buttons">${!app.targets.some(t=>t.enabled)?link('targets','接入语音系统','target','primary'):''}
   ${button('recipes','已有评测方案','sets')+link('library','选择录音','library')+(app.trends?link('trends/archive','观察历史版本','arrow','text'):'')}</div></section>`)
 if(!items.length)return
 function draw(){
  const term=$('#regQuery').value.toLowerCase().trim(),status=$('#regStatus').value
  history.replaceState({...history.state,regSearch:{term,status}},'')
  const list=items.filter(x=>(!status||x.state===status)&&(x.name+' '+x.baselineName).toLowerCase().includes(term))
  $('#regPlans').innerHTML=list.length?rows(['计划','运行规则','规模','下一次','状态','操作'],list.map(x=>`<tr>
   <td class="name"><a href="#regression/plan/${x.id}">${esc(x.name)}</a><p>修订 ${x.revision} · ${x.runs} 轮</p></td>
   <td>${esc(cycle(x))}<p>${esc(x.baselineName||'仅采集')}</p></td>
   <td>${x.samples} 题 · ${x.total} 通<p>预留 ${money(x.estimate)}</p></td>
   <td>${x.nextDue?stamp(x.nextDue,x.zone):'—'}</td>
   <td>${badge(planName[x.state])}</td><td>${link('regression/plan/'+x.id,'查看计划','arrow','text')}</td></tr>`).join(''),'regTable'):
   empty('没有匹配的计划','可清空搜索或切换状态。',button('clearReg','清空筛选'))
 }
 $('#regQuery').value=history.state?.regSearch?.term||''
 $('#regStatus').value=history.state?.regSearch?.status||''
 $('#regQuery').oninput=draw;$('#regStatus').onchange=draw
 actions.clearReg=()=>{$('#regQuery').value='';$('#regStatus').value='';draw()}
 draw()
}
export async function historyPage(filter,rev){
 const states={'':'全部状态',WAITING:'待确认',RUNNING:'执行中',ISSUE:'异常轮次',REVIEW:'需复听',SKIPPED:'已跳过',FINISHED:'已出报告',CANCELLED:'已取消'}
 const prior=history.state?.regPage||{}
 let offset=prior.offset||0,plan=prior.plan||'',serial=0
 const plans=await api(plansPath)
 if(rev!==app.revision)return
 main.innerHTML=title('回归运行记录','点击轮次查看原任务、异常和历次报告。',refresh()+createLink())+regTabs('regression/history')+
 `<section class="panel"><div class="panelHead"><div class="buttons">
 <select aria-label="选择计划" id="regFilterPlan">${options({'':'全部计划',...Object.fromEntries(plans.map(p=>[p.id,p.name]))},plan)}</select>
 <select id="regFilter" aria-label="轮次筛选">${options(states,filter||'')}</select></div><span id="roundCount"></span></div>
 <div id="roundRows"></div></section>`
 async function draw(){
  const ticket=++serial
  const items=await api(runsPath+'?'+new URLSearchParams({offset,filter:filter||'',plan}))
  if(ticket!==serial||rev!==app.revision)return
  const count=Number(items[0]?.matched||0)
  if(!count&&offset){offset=0;return draw()}
  history.replaceState({...history.state,regPage:{offset,plan}},'')
  $('#roundCount').textContent=count+' 轮'
  $('#roundRows').innerHTML=items.length?regTable(items)+
   (count>25?'<div class="buttons pad">'+(offset?button('regPage:prev','上一页'):'')+
    chip('第 '+(offset/25+1)+' 页')+(offset+items.length<count?button('regPage:next','下一页'):'')+'</div>':''):
   empty('没有符合条件的轮次','切换计划或清空条件。',link('regression','查看所有计划'))
 }
 $('#regFilterPlan').onchange=e=>{offset=0;plan=e.target.value;draw()}
 $('#regFilter').onchange=e=>{
  const key=e.target.value
  history.pushState({regPage:{plan,offset:0}},'','#regression/history/'+key)
  go('regression/history/'+key)
 }
 actions.regPage=k=>{offset+=k==='prev'?-25:25;return draw()}
 await draw()
}
