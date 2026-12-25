import {app,modal,dialog,button,esc,chip,rows as table} from '../ui.js'
import {names,tone} from './timing-data.js'
import {preparePlan} from '../labeling/cases.js'
import {batchCases} from '../labeling/batch-cases.js'

function totals(calls){
 const available=calls.filter(v=>v.check.waves)
 const good=available.filter(v=>tone(v.verdict)==='green').length
 const issue=available.filter(v=>v.issue).length
 const unknown=available.length-good-issue
 const old=available.filter(v=>tone(v.previous)==='green').length
 return {count:calls.length,old,good,issue,unknown,missing:calls.length-available.length,
    changed:available.filter(v=>v.changed).length,reviewed:available.filter(v=>v.detail).length}
}
const score=x=>x.count>x.missing?x.old+' → '+x.good+' / '+(x.count-x.missing):'—'

export function showSummary(list,job,part,candidate){
 const checked=list.flatMap(x=>x.versions)
 const sides=candidate?['A',candidate]:['A']
 const samples=[...new Set(list.map(r=>r.sample))]
 const measurements=totals(checked)
 const waitCases=new Map()
 for(const row of list){
  const source=row.versions.find(v=>v.check.source&&v.check.action==='WAIT'&&v.detail&&!v.detail.requireReply)?.check.source
  if(source)waitCases.set(row.sample,{id:source.id,index:source.position,version:source.version,sample:row.sample,batch:'等待后接话复测'})
 }
 const followed=checked.filter(v=>v.detail?.requireReply)
 const topics={...names,WAIT:'只查等待',WAIT_REPLY:'等待后接话'}
 const head=['动作',...sides.flatMap(s=>[s+' 通过 · 原 → 现',s+' 异常 / 待核']),'变化','缺证据']
 if(candidate)head.push('转异常 / 转通过 / 待核')
 const action=v=>v?.detail?.requireReply?'WAIT_REPLY':v?.check.action
 const breakdown=['',...Object.keys(topics)].flatMap(k=>{
  const block=checked.filter(v=>!k||action(v)===k)
  if(!block.length)return []
  const total=totals(block)
  const cells=sides.map(side=>{
   const data=totals(block.filter(v=>v.slot===side))
   return `<td><strong>${score(data)}</strong></td><td>${data.count>data.missing?data.issue+' / '+data.unknown:'—'}</td>`
  }).join('')
  const matched=candidate?list.filter(r=>!k||action(r.versions.find(v=>v.detail)||r.versions.find(v=>v.check.action))===k):[]
  const pairs=candidate?'<td>'+['lost','fixed','unknown'].map(s=>matched.filter(r=>r.pair===s).length).join(' / ')+'</td>':''
  return [`<tr><td>${k?topics[k]:'合计'}</td>${cells}<td>${total.changed}</td><td>${total.missing}</td>${pairs}</tr>`]
 })
 dialog('时序复核汇总',`<section id="timingSummary">
  <div class="hint">${part?'本页':''}筛选命中 ${list.length} 题次，带入同题的 ${checked.length} 通。
   ${measurements.reviewed} 通重算，${checked.length-measurements.missing-measurements.reviewed} 通沿用原判，${measurements.missing} 通缺少可用证据。</div>
  <p>通过列为原判通过数 → 复核通过数 / 有证据的通数。异常与待核按复核结果统计，变化与缺证据合计各版本。</p>
  ${table(head,breakdown.join(''),'tvTable')}
  ${candidate?`<p>A → ${candidate} 按同题次复核表现对照。转异常指 A 通过而 ${candidate} 异常，转通过为相反情况。任一侧证据不全、未形成重叠或待确认时计入配对待核。</p>`:''}
  ${followed.length?`<p>加测续说后接话 ${followed.length} 通，时序通过 ${totals(followed).good} 通。${followed.filter(x=>x.verdict==='SILENT').length} 通未检出接话。</p>`:''}
  ${waitCases.size?`<div class="tvFollow"><span>${waitCases.size} 道等待题只查等待。保持沉默也可能通过，不能据此判断是否回应。</span>${button('reviewFollow','补测接话 · '+waitCases.size+' 题','ear')}</div>`:''}
  <div class="tvSummaryVersions">${sides.map(s=>`<div>${chip(s,'blue')}<span>${esc(checked.find(t=>t.slot===s)?.name)}</span></div>`).join('')}</div>
  <p class="small">只核对当前时序证据，不改变原报告及听评意见。新建复测会按题目去重并清空系统选择，仍需预检确认。</p>
  <div class="buttons end">${button('close','返回复听')}
    ${app.regressionEnabled?button('reviewReg','创建回归计划','repeat'):''}
    ${button('reviewDraft','带入新评测 · '+samples.length+' 题','arrow','primary')}</div>
 </section>`,'listen timingDialog')
 const title='标注复测 · '+job.title
 const follow=modal.querySelector('[data-act="reviewFollow"]')
 if(follow){
  if(waitCases.size>200){follow.disabled=true;follow.textContent='请先筛选至 200 题以内'}
  else follow.onclick=()=>batchCases([...waitCases.values()],()=>{},'follow-up')
 }
 const plan=modal.querySelector('[data-act="reviewReg"]')
 if(plan)plan.onclick=()=>preparePlan(samples,title,true)
 modal.querySelector('[data-act="reviewDraft"]').onclick=()=>preparePlan(samples,title)
}
