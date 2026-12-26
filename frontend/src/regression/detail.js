import {app,$,main,actions,go,button,link,empty,api,title,chip,esc,state,dialog,modal,rows,busy,toast} from '../ui.js'
import {plansPath,runsPath,money,stamp,badge,planFacts,planName,origin,runName,reportsUrl} from './shared.js'
import {decisionPanel,scopeBadge} from '../analysis/decision/index.js'
import {regTable} from './dashboard.js'
import {bindPlan,bindRound,permitView} from './commands.js'
import {controls} from '../tasks/controls.js'
import {labelScopes} from '../shared/label-rules.js'
import {errorRate,recognitionOnly,reportColumns,timingCount} from '../shared/asr-metrics.js'

const statusNote=(d)=>d.settings.baseline?'原始基线与本轮候选分别保留。':'本轮只采集一版，完成后请指定基线。'
export async function planDetail(id,rev){
 const [data,records]=await Promise.all([api(plansPath+'/'+id),api(runsPath+'?plan='+id)])
 if(rev!==app.revision)return
 const {plan:p,versions,source,open}=data,d=p.definition
 const terminal=p.state==='ENDED',active=p.state==='ACTIVE'
 const admin=app.admin&&!terminal
 const launch=admin&&data.enabled&&!open&&p.state!=='PAUSED'
 const warning=source.missing?'来源回归集不可用':source.paused?'来源回归集已暂停':
  source.version&&source.version!==d.settings.suiteVersion?'来源回归集已到修订 '+source.version+'，新增 '+source.added+' 题，移除 '+source.removed+' 题':''
 main.innerHTML=title(d.settings.name,'回归计划 · 修订 '+p.revision+' · '+planName[p.state],
    link('regression','全部计划','back')+(app.trends?link('trends/plan/'+id,'版本趋势','jobs'):'')+
    (launch?button('regStart','立即运行','play','primary'):''))+
  (warning?'<p class="hint">'+esc(warning)+'。当前计划仍保留原选择。编辑后重新选择题集才会更新。</p>':'')+
  `<div class="plan regLayout"><div><section class="panel pad">
   <div class="spread"><h2>${badge(planName[p.state])}　${p.nextDue?'下次 '+stamp(p.nextDue,d.settings.calendar.zone):'当前无排期'}</h2>
   <div class="buttons">${admin&&data.enabled&&!open?link('regression/edit/'+id,'编辑计划','gear','text'):''}
    ${admin&&(active||data.enabled)?button('regState:'+(active?'PAUSED':'ACTIVE'),active?'暂停计划':p.state==='DRAFT'?'启用计划':'恢复计划')+button('regState:ENDED','结束计划',null,'text danger'):''}</div></div>
   <p>${open?'已有未结束轮次，请先查看下方记录。':terminal?'此计划已结束，原始结果保留。':active?'启用后接受指定的新版本和排期。':'未启用时不会创建定时任务。'}</p>
   ${!app.admin?button('unlock','验证管理权限','gear'):''}
   ${data.enabled&&active&&app.admin&&!open&&d.settings.baseline?button('regVersion','指定新版本运行','target','text'):''}
   </section>
   ${permitView(data)}
   <section class="panel"><div class="panelHead"><h2>运行记录</h2><div class="buttons">${button('regRefresh','刷新','repeat','text')+button('regAll','全部轮次','arrow','text')}</div></div>
    <div id="regRecent">${records.length?regTable(records):'<p class="pad">尚无执行记录。可以先运行一次，核对自动报告。</p>'}</div></section>
   <details class="panel pad"><summary>修订历史 · ${versions.length}</summary>
   ${versions.map(v=>`<p>r${v.revision}　${stamp(v.created)} · ${esc(v.name)} · ${esc(v.baselineName||'单版采集')} · ${v.total} 通</p>`).join('')}</details>
  </div><section class="panel pad regSummary"><h2>范围与预算</h2>${planFacts(d,data.upcoming)}
  <details><summary>固定录音 · ${d.settings.samples.length} 题</summary><ol class="regPrints">${d.settings.samples.map((id,i)=>{
   const s=app.samples.find(x=>x.id===id)
   return '<li>'+esc(s?.title||'原题不可用')+' · '+d.fingerprints[i].slice(0,12)+'</li>'
  }).join('')}</ol></details></section></div>`
 bindPlan(data)
 if(open||p.nextDue)watchPlan(id,rev,records,open,p.nextDue)
 actions.regAll=()=>{
  history.pushState({regPage:{plan:id,offset:0}},'','#regression/history');go('regression/history')
 }
 actions.regVersion=()=>{
  const targets=app.targets.filter(t=>t.enabled)
  dialog('指定新版本运行',`<form id="regVersion"><p>本轮使用选定版本，原计划不变。相同版本再次加入会找回原轮次。</p>
   <label>候选系统<select required name="target"><option value="">选择版本</option>${targets.map(t=>'<option value="'+t.id+'">'+esc(t.name+' · '+t.revision)+'</option>').join('')}</select></label>
   <div id="joinCost" class="hint">选择版本后核对计划</div>
   <div class="buttons end">${button('close','取消')}<button class="primary" disabled>加入并运行</button></div></form>`)
  const f=$('#regVersion')
  let n=0
  f.elements.target.onchange=async()=>{
   const target=f.elements.target.value,seq=++n
   const start=f.querySelector('.primary')
   start.disabled=true
   if(!target)return
   try{
    const next=await api(plansPath+'/'+id+'/preview-version',{target,revision:p.revision})
    if(!f.isConnected||seq!==n)return
    $('#joinCost').innerHTML=planFacts(next.definition)
    start.textContent=next.definition.external?'加入并等待确认':'加入并运行'
    start.disabled=false
   }catch(e){if(seq===n&&f.isConnected)$('#joinCost').textContent=e.message}
  }
  f.onsubmit=e=>{
   e.preventDefault()
   if(f.querySelector('.primary').disabled)return
   busy(e.submitter,async()=>{
    const data=await api(plansPath+'/'+id+'/versions',{target:f.elements.target.value,revision:p.revision})
    modal.close();go('regression/run/'+data.id)
   })
  }
 }
}

// 等待中的计划只轮询运行摘要。避免在打开确认框或正在使用表格时替换内容。
function watchPlan(id,rev,rows,open,due){
 const previous=JSON.stringify(rows)
 setTimeout(async()=>{
  if(rev!==app.revision)return
  try{
   if(!document.hidden&&!modal.open){
    const next=await api(runsPath+'?plan='+id)
    if(rev!==app.revision)return
    if(!modal.open&&!$('#regRecent')?.contains(document.activeElement)&&JSON.stringify(next)!==previous){
     const active=next.some(r=>['RUNNING','WAITING'].includes(r.status))
     if(active!==open||next[0]?.id!==rows[0]?.id){go('regression/plan/'+id);return}
     $('#regRecent').innerHTML=regTable(next)
     rows=next
    }
   }
  }catch{if(rev===app.revision)toast('暂时无法刷新，正在重新连接')}
  if(rev===app.revision)watchPlan(id,rev,rows,open,due)
 },open?3000:Math.min(60000,Math.max(5000,due-Date.now()+3500)))
}

function perPair(pair,i,id,version,taskIndex){
 const {report:r}=pair,[baseline,c]=reportColumns(r)
 const href=reportsUrl(id,version,i)
 const issues=[['退步',c.regressed],['修复',c.fixed],['仍失败',r.rows.filter(x=>x.changes[1]==='仍失败').length],['failed',c.failed],['manual',r.rows.filter(x=>{
  const v=x.calls[1];return v?.severe||v?.review?.rejected||v?.review?.pending||['ISSUE','UNSURE'].includes(v?.review?.quick)
 }).length]]
 const task=taskIndex.get(c.line.job)
 const shared=r.rows.filter(x=>x.calls.every(v=>v?.status==='DONE'&&v.hit!=null))
 const baselineHits=shared.filter(x=>x.calls[0].hit).length,candidateHits=shared.filter(x=>x.calls[1].hit).length
 return `<article class="panel pad regPair"><div class="spread"><h3>${esc(c.system)}</h3>
 ${badge(scopeBadge(r.scopeAnalysis?.columns[1],c.decision))}</div>
 <p>完成 ${c.completed} / ${c.planned} · ${recognitionOnly(c)?'原话识别，不计时序':`共同有效首声 ${r.commonTurns} 个话轮 · 时序达标 ${timingCount(c)}`}</p>
 ${c.asrPlanned?`<p>${c.commonAsr==null?'此版报告未记录字符统计，可到识别结果查看':c.commonAsr?`共同可判识别题 ${c.commonAsr} 题次 · 字符错误率从 ${errorRate(baseline,true)} 到 ${errorRate(c,true)}`:'缺少共同可判的识别终稿'}</p>`:''}
 <p>独立输入达标 ${c.worstPass} / ${c.inputs} · 最低要求 ${r.gate.passPct}% · 至少 ${r.gate.minInputs} 个独立输入</p>
 <p>${shared.length?'共同可判 '+shared.length+' 题次 · 基线命中 '+baselineHits+' · 候选命中 '+candidateHits:'两版没有共同可判的文字'}${c.judged?' · 候选文字命中 '+c.hit+' / '+c.judged:''}</p>
 <p class="small">${esc([...c.blocks,...c.pending].join('、')||'达到当前设定条件')}</p>
 ${r.scopeAnalysis?decisionPanel(r.scopeAnalysis):'<p class="hint">旧报告未保存分栏依据。保留原有结论。</p>'}
 <div class="buttons">${issues.filter(([,n])=>n).map(([k,n])=>link(href+'/'+k,(k==='failed'?'失败':k==='manual'?'听评异常':k)+' '+n,null,'findingLink')).join('')}
 ${link(href,'查看同题报告','arrow','text')}${app.regressionEnabled&&app.admin&&task?.state==='COMPLETED'?button('regBaseline:'+task.index+'-'+c.line.slot,'设为下轮基线',null,'text'):''}</div></article>`
}
function resultBox(data,report,version){
 const {run:r,definition:d,reports:history}=data
 const inputs=new Map(data.tasks.map((x,i)=>[x.id,{index:i,state:x.status}]))
 return `<section class="panel pad"><div class="spread"><h2>${esc(report.signal)}　${badge(report.decision)}</h2>
 <div class="buttons"><select aria-label="报告修订" id="regReportVersion">${history.map(x=>`<option value="${x.version}" ${x.version===version?'selected':''}>报告 r${x.version} · ${stamp(x.created)}</option>`).join('')}</select>
 ${app.admin?button('regRecompute','按最新听评重算','repeat','text'):''}</div></div>
 <div class="regNumbers">${[['原规则新增退步',report.regressed],['原规则修复',report.fixed],['听评异常',report.manual],['待核',report.unknown],['新增通数',report.total]].map(([k,n])=>`<div><span>${k}</span><strong>${report.pairs.length||k==='新增通数'?n:'—'}</strong></div>`).join('')}</div>
 <p>${report.small?'小样仅作回归检查。':''}${report.pairs.length?((report.affected!=null?'合计 '+report.affected+' 个异常题次（去重），其中严重错误 '+report.severe+' 个。':'')+'各项分候选统计，自动结论未经过人工验收。'):'采集结束，请检查原始结果。'}</p>
 <p class="small">预留 ${money(d.estimate)} · 实报 ${money(report.cost)} · 已上报 ${report.charged} / ${report.total} 通 · 未上报 ${report.total-report.charged} 通</p>
 ${app.regressionEnabled&&!report.pairs.length&&data.tasks[0].status==='COMPLETED'&&app.admin?button('regBaseline:0-A','将本次结果设为基线','target','primary'):''}
 </section>${report.pairs.map((pair,i)=>perPair(pair,i,r.id,version,inputs)).join('')}`
}

export async function runDetail(key,rev){
 const [id,n]=key.split('~')
 const data=await api(runsPath+'/'+id)
 const {run:r,tasks,definition:d}=data
 const version=Number(n)||r.reportNo
 const report=version?await api(runsPath+'/'+id+'/reports/'+version):null
 if(rev!==app.revision)return
 const scope=labelScopes(d.settings.samples),canCheck=report&&app.admin&&scope.timing
 const recognition=report&&app.admin&&scope.recognition.size>0
 main.innerHTML=title(r.name,origin[r.origin]+' · '+stamp(r.created)+' · 计划修订 '+r.revision+' · '+runName[r.status],
   link('regression/plan/'+r.planId,'返回计划','back')+(app.trends?link('trends/plan/'+r.planId,'版本趋势','jobs'):''))+
  (report?resultBox(data,report,version):`<section class="panel pad"><h2>${badge(runName[r.status])}</h2>
   <p>${esc(r.notice||statusNote(d))}</p>
   ${r.status==='WAITING'?planFacts(d)+(app.admin?'<div class="buttons">'+button('regConfirm','核对并确认','play','primary')+button('regDismiss','取消本轮')+'</div>':button('unlock','验证管理权限')):''}
   ${r.status==='REPORT_ERROR'&&app.admin?button('regRecompute','只重算报告','repeat'):''}
  </section>`)+
  (tasks.length?`<section class="panel"><div class="panelHead"><h2>原始任务</h2><span class="small">${r.status==='RUNNING'?'后台执行中，结束后自动生成报告。':'点击任务查看原声或按项补跑。'}</span></div>
  ${rows(['任务','状态','完成','操作'],tasks.map(t=>`<tr><td class="name">${link('report/'+t.id,t.title,null,'text')}<p>${esc(t.notice)}</p></td>
   <td>${state(t.status)}</td><td>${t.done} / ${t.total}</td><td><div class="buttons">${controls({...t,scope:'FIXED'})}${canCheck?link('labels/timing/'+t.id,'时序复核','wave','text')+link('labels/answers/'+t.id,'回答复核','ear','text'):''}${recognition?link('report/'+t.id+'/recognition','识别结果','ear','text'):''}${link('report/'+t.id,'查看任务','arrow','text')}</div></td></tr>`).join(''),'regTable')}</section>`:'')
 bindRound(data)
 if($('#regReportVersion'))$('#regReportVersion').onchange=e=>go('regression/run/'+id+'~'+e.target.value)
 if(r.status==='RUNNING')watch(id,rev,JSON.stringify(data.tasks))
}
function watch(id,rev,last){
 setTimeout(async()=>{
  if(app.revision!==rev)return
  try{
   if(!modal.open&&!document.hidden){
    const d=await api(runsPath+'/'+id)
    if(app.revision!==rev)return
    if(!modal.open&&(d.run.status!=='RUNNING'||JSON.stringify(d.tasks)!==last)){
     await runDetail(id,rev);return
    }
   }
  }catch{if(app.revision===rev)toast('暂时无法刷新，正在重新连接')}
  if(app.revision===rev)watch(id,rev,last)
 },1500)
}
