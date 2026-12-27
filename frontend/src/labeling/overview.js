import {app,button,link} from '../ui.js'
import {stage} from './queue/work.js'
import {working} from './jobs.js'

const stopped=t=>t&&['PAUSED','INTERRUPTED','FAILED'].includes(t.state)
export const sections={
 all:['全部录音',()=>true],
 fresh:['待预标',(r,t)=>!t&&!r.total&&r.splitName!=='train'],
 timing:['待核时序',(r,t)=>!working(t)&&stage(r)==='timing'],
 convert:['待转时序题',r=>stage(r)==='convert'],
 content:['待核内容',r=>r.contentTodo>0&&r.usable],
 done:['时序已出题',r=>stage(r)==='done'],
 inputRisk:['题内需核',r=>!!r.inputRisk],
 training:['训练',r=>r.splitName==='train'],
 manual:['逐段处理',r=>stage(r)==='manual'||stage(r)==='other'],
 active:['预标中',(_,t)=>working(t)],
 retry:['暂停或异常',(_,t)=>stopped(t)],
 pending:['有未处理片段',r=>r.total>r.reviewed],
 suspect:['有疑点',r=>r.suspect>0],
 differences:['转写分歧',r=>r.differences>0],
 ready:['可预览',r=>r.confirmed>0],
 linked:['已关联',r=>r.caseCount>0]
}
const count=(list,key)=>list.reduce((n,r)=>n+Number(r[key]||0),0)

export function summary(host,records,progress,chosen,change){
 const active=host.contains(document.activeElement)?document.activeElement?.dataset.slice:null
 const tasks=records.map(r=>progress.get(r.id)).filter(Boolean)
 const local=tasks.reduce((best,t)=>t.engine==='local'&&(!best||t.created>best.created)?t:best,null)
 const inProgress=tasks.filter(working).length,ended=tasks.filter(t=>t.state==='COMPLETED').length
 const mainKeys=['all','fresh','timing','convert','done','content','inputRisk','training','manual']
 const stats=primary=>Object.entries(sections).filter(([k])=>mainKeys.includes(k)===primary).map(([key,[label,test]])=>{
  const amount=records.filter(r=>test(r,progress.get(r.id))).length
  if(['fresh','manual','active','retry'].includes(key)&&!amount&&chosen!==key)return ''
  const meaning={content:'已关联且要求实答的题目中，仍缺本版语义核准的录音',timing:'有机器候选且本录音尚未确认时序',inputRisk:'已关联用例的输入范围内有待核提示',pending:'按整份录音的剩余片段统计，与转题状态可能重叠',fresh:'没有预标任务且没有标注片段',ready:'已有确认结果，可预览用例',linked:'已有关联用例'}
  return `<button type="button" data-slice="${key}" aria-pressed="${key===chosen}" title="${meaning[key]||label}">
    <span>${label}</span><b>${amount}</b></button>`
 }).join('')
 const details=[new Set(records.map(x=>x.sourceId)).size+' 个来源',new Set(records.map(x=>x.batch)).size+' 批',
  '已处理 '+count(records,'reviewed')+' / '+count(records,'total')+' 段']
 if(count(records,'leads'))details.push(count(records,'leads')+' 处可能漏字')
 if(count(records,'cues'))details.push(count(records,'cues')+' 处动作提示')
 if(count(records,'differences'))details.push(count(records,'differences')+' 处转写分歧')
 host.innerHTML=`<div class="labelCounters" role="group" aria-label="当前筛选中的录音数，可按状态查看">${stats(true)}</div>
  <div class="labelMinor" role="group" aria-label="按片段或预标进度筛选">${stats(false)}</div>
  <div class="labelScope"><span>${details.join(' · ')}</span>
   ${tasks.length?`<span class="labelProgress" role="status">预标完成 ${ended} / ${tasks.length} 份
     ${inProgress?`<progress value="${ended}" max="${tasks.length}" aria-label="预标完成进度"></progress>`:''}
     ${button('manageLabels','查看进度',null,'text')}
     ${local&&app.originalRecordings?link('labels/effect/'+local.id,'预标效果','jobs','text'):''}</span>`:''}</div>`
 for(const b of host.querySelectorAll('[data-slice]'))b.onclick=()=>change(b.dataset.slice)
 if(active)host.querySelector('[data-slice="'+active+'"]')?.focus({preventScroll:true})
}
