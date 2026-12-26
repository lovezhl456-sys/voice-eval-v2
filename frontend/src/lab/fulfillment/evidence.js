import {chip,esc,rows,link,date,state} from '../../ui.js'
import {usesTool} from './sequence.js'

const grades={PASS:['通过','green'],FAIL:['未通过','red'],REVIEW:['待核','amber']}
const status=code=>chip(...(grades[code]||grades.REVIEW))
const value=x=>x==null?'—':esc(x)

function eventLinks(steps){
 return steps.filter(n=>n>0).map(n=>
  `<button type="button" class="text" data-fu-jump="${n}" aria-label="查看第 ${n} 步证据">第 ${n} 步</button>`).join('')
}

function metrics(m,lab){
 const values=lab?
  [['原文字命中',m.legacyMatches],['工具请求',m.requests],['实际写入',m.writes],['已播告知',m.spoken]]:
  [['工具请求',m.requests],['累计写入',m.writes],['回滚',m.rollbacks],['回执复用',m.replayed],['模拟播出',m.spoken]]
 return '<div class="fuMetrics">'+values.map(([name,count])=>
  `<div><small>${name}</small><strong>${value(count)}</strong></div>`).join('')+'</div>'
}

function differences(changes){
 if(!changes.length)return ''
 const body=changes.map(item=>`<tr>
  <td>${esc(item.field)}</td><td>${value(item.before)}</td><td>${value(item.expected)}</td>
  <td><b>${value(item.after)}</b></td><td>${status(item.status)}</td></tr>`).join('')
 return '<h3>状态变化</h3>'+rows(['对象','初始','预期','最终','判断'],body,'fuChanges')
}

function findingList(findings){
 if(!findings.length)return ''
 return `<details class="fuFindings"><summary>逐项查看异常与缺证 · ${findings.length} 条</summary>
  ${findings.map(f=>`<p>${status(f.status)} ${esc(f.reason)} ${eventLinks([f.step])}</p>`).join('')}
 </details>`
}

export function assessment(result){
 const {source,verdict,summary,checks,changes,findings}=result
 const lab=source==='LAB'
 const items=checks.map(c=>`<li>
  ${status(c.status)}
  <div><b>${esc(c.label)}</b> ${eventLinks(c.steps)}
   <p>${esc(c.reason)}</p></div>
 </li>`).join('')
 return `<section class="fuPanel panel fuAssessment" data-fu-verdict="${esc(verdict)}">
  <div class="fuRow"><h2>${lab?'对练证据':'沙箱核验'} ${status(verdict)}</h2>
   <small>${lab?'仅查看已存记录':'独立模拟 · 不计入固定评测'}</small>
  </div>
  <p class="fuSummary">${esc(summary)}</p>
  ${metrics(result.metrics,lab)}
  ${differences(changes)}
  <h3>逐项核对</h3>
  <ul class="fuChecks">${items}</ul>
  ${findingList(findings)}
  <p class="fuNote">“—” 表示没有可核实的证据。规则版本 ${esc(result.ruleVersion)}</p>
 </section>`
}

function receipt(event,catalog){
 if(!usesTool(event.action))return '—'
 const reply=catalog.receipts[event.receipt]||({UNAVAILABLE:'未接入',CONFLICT:'请求号冲突'})[event.receipt]
 const result=reply?esc(reply):'无回执'
 return (event.key?'<b>'+esc(event.key)+'</b> · ':'')+result+(event.duplicate?' '+chip('重试','blue'):'')
}

export function eventTable(result,scene,catalog){
 if(!result.events.length)return ''
 const content=result.events.map(event=>`<tr data-fu-step="${event.step}" tabindex="-1">
  <td>${event.step}</td>
  <td><b>${esc(event.label)}</b><small>${esc(scene?.objects[event.object])}</small></td>
  <td>${receipt(event,catalog)}</td>
  <td>${value(event.writes)}</td><td>${value(event.active)}</td>
  <td>${event.played?chip('已播出','blue'):'—'}</td>
  <td>${esc(event.detail)}</td>
 </tr>`).join('')
 return `<section class="panel fuPanel fuEvents">
  <div class="fuRow"><h2>逐步证据</h2><small>${result.source==='LAB'?'对练原记录':'本次模拟 · '+result.events.length+' 步'}</small></div>
  ${rows(['步骤','动作与对象','请求号与工具回执','累计写入','有效记录','模拟播出','判定依据'],content,'fuEventRows')}
 </section>`
}

export function readOnlyContext(result,input,catalog){
 const lab=result.lab
 if(lab)return `<section class="panel fuPanel">
  <div class="fuRow"><h2>原对练记录</h2>${state(lab.status)}</div>
  <p>${date(lab.created)} · ${lab.durationMs==null?'时长未记录':(lab.durationMs/1000).toFixed(1)+' 秒'} · ${lab.hasAudio?'录音可查':'缺少录音'}</p>
  <p>文字命中只能说明回答中出现了配置词。确认是否写入须核对工具回执，确认是否告知须核对实播。</p>
  ${lab.assisted?'<p>本通含人工干预。</p>':''}
  ${link('study/'+lab.id,'回到原对练报告','ear')}
 </section>`
 // 存档保留每次请求的预设值。重复请求可能重放前次回执，与本次预设不同。
 const configured=input.steps.map((step,i)=>{
  const event=result.events[i]
  const title=esc(event?.label||'历史动作')
  if(!usesTool(step.action))return '<li>'+title+'</li>'
  const receipt=esc(catalog.receipts[step.receipt]||'未知')
  return '<li>'+title+' · '+esc(step.key)+' · 预设'+receipt+'</li>'
 }).join('')
 return `<section class="panel fuPanel">
  <h2>已保存的沙箱条件</h2>
  <p>${input.adapter?'工具适配器已接入':'未接入工具适配器'} · ${esc(catalog.audioStates[input.audio])} · ${input.steps.length} 步</p>
  <ol class="fuSavedSteps">${configured}</ol>
  <p>显示保存时的模拟结果。下方「逐步证据」列出当时收到的回执。</p>
 </section>`
}
