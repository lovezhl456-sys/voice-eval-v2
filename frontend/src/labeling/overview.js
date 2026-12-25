import {app,button,link} from '../ui.js'
import {working} from './jobs.js'

const stopped=t=>t&&['PAUSED','INTERRUPTED','FAILED'].includes(t.state)
export const sections={
 all:['录音',()=>true],
 fresh:['未预标',(r,t)=>!t&&!r.total],
 active:['预标中',(_,t)=>working(t)],
 retry:['暂停或异常',(_,t)=>stopped(t)],
 pending:['待处理',r=>r.total>r.reviewed],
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
 const stats=Object.entries(sections).map(([key,[label,test]])=>{
  const amount=records.filter(r=>test(r,progress.get(r.id))).length
  if(key==='fresh'&&!amount&&chosen!==key)return ''
  const meaning={fresh:'没有预标任务且没有标注片段',ready:'已有确认结果，可预览用例',linked:'已有关联用例'}
  return `<button type="button" data-slice="${key}" aria-pressed="${key===chosen}" title="${meaning[key]||label}">
    <span>${label}</span><b>${amount}</b></button>`
 }).join('')
 const details=[new Set(records.map(x=>x.sourceId)).size+' 个来源',new Set(records.map(x=>x.batch)).size+' 批',
  '已处理 '+count(records,'reviewed')+' / '+count(records,'total')+' 段']
 if(count(records,'leads'))details.push(count(records,'leads')+' 处可能漏字')
 if(count(records,'cues'))details.push(count(records,'cues')+' 处动作提示')
 if(count(records,'differences'))details.push(count(records,'differences')+' 处转写分歧')
 host.innerHTML=`<div class="labelCounters" role="group" aria-label="当前筛选中的录音数，可按状态查看">${stats}</div>
  <div class="labelScope"><span>${details.join(' · ')}</span>
   ${tasks.length?`<span class="labelProgress" role="status">预标完成 ${ended} / ${tasks.length} 份
     ${inProgress?`<progress value="${ended}" max="${tasks.length}" aria-label="预标完成进度"></progress>`:''}
     ${button('manageLabels','查看进度',null,'text')}
     ${local&&app.originalRecordings?link('labels/effect/'+local.id,'预标效果','jobs','text'):''}</span>`:''}</div>`
 for(const b of host.querySelectorAll('[data-slice]'))b.onclick=()=>change(b.dataset.slice)
 if(active)host.querySelector('[data-slice="'+active+'"]')?.focus({preventScroll:true})
}
