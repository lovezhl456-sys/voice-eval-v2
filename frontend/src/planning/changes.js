import {app,$,button,dialog,modal,esc,plans,draft,link,busy} from '../ui.js'
import {sameOrder,protectedPlan} from './draft-store.js'
import {difference,summarizeChange} from './selection-change.js'
import {conflicts,sampleIndex,targetIndex} from './catalog.js'
import {releaseNote,reportPath,scopeLabel,versionNames} from './handoff.js'

export function sourceLabel(plan,info){
 const set=app.sets.find(g=>g.id===info.group)
 const exact=set&&sameOrder(set.samples,plan.samples)
 const name=info.name==='manual'?'手填名称':info.name==='legacy'?'沿用旧名称':info.name==='recipe'?'方案名称':''
 const origin=set?(exact?set.name:'由「'+set.name+'」调整'):info.origin
 return [name,origin].filter(Boolean).join(' · ')
}

function caption(plan){
 return `<strong class="swap-name">${esc(plan.title||'未命名评测')}</strong>
  <p>${esc(scopeLabel(plan))}</p><p class="small">${esc(versionNames(plan))}</p>`
}

export function restrictions(plan){
 if(!protectedPlan(plan))return ''
 const source=plan.selection?.job||plan.basis
 const original=source?app.jobs.find(job=>job.id===source):null
 const name=plan.mode==='INBOUND'?'接听任务':plan.selection?.job&&plan.selection.job!==plan.basis?'指定补跑':'基线复测'
 const label=original?.title||plan.title||name
 const path=reportPath(plan)
 return `<section class="swap-protection"><div class="spread"><strong>原计划 · ${name}</strong>
  ${path?link(path,'查看原报告','arrow','text'):''}</div>
  <p><span class="swap-name">${esc(label)}</span>　${esc(scopeLabel(plan))}</p>
  <p>勾选只影响暂选。另建时改为直接回放一遍，${esc(releaseNote(plan))}需重新选系统并预检。</p></section>`
}

// 收起时不创建数百个题目节点。展开后用用例标识定位，重名题也能回到原行。
export function showDifferences(before,after,locate,{title='核对选题差异',notice='',action='',accept,from='原计划',to='变更后'}={}){
 const d=difference(before.samples,after.samples)
 const catalog=sampleIndex(),issues=conflicts(after)
 const parts=[['新增',d.added],['移出',d.removed],['顺序变化',d.reordered]]
 const lines=parts.map(([label,ids])=>{
  const entries=ids.map(id=>{
   const item=catalog.get(id)
   const index=map=>map.has(id)?'第 '+(map.get(id)+1)+' 题':'—'
   const name=item?(item.originalNo?'#'+item.originalNo+' · ':'')+item.title:'用例已失效'
   return `<li class="change-entry"><span>${index(d.from)} → ${index(d.to)}</span>
     <strong>${esc(name)}</strong>${item&&locate?`<button type="button" class="text" data-locate="${esc(id)}">定位用例</button>`:''}</li>`
  })
  return `<details ${ids.length?'open':''}><summary>${label} · ${ids.length} 题</summary><ul>${entries.join('')}</ul></details>`
 }).join('')
 const cost=summarizeChange(before,after,targetIndex(),d,false)
 dialog(title,`<div id="changeDetails">
  <div class="swap-pair"><div><small>${esc(from)}</small>${caption(before)}</div><div><small>${esc(to)}</small>${caption(after)}</div></div>
  ${notice?'<p class="hint">'+esc(notice)+'</p>':''}${cost?'<p>'+esc(cost)+'</p>':''}
  <details ${issues.length?'open':''}><summary>不兼容 · ${issues.length} 项</summary>${issues.map(text=>'<p class="warn">'+esc(text)+'</p>').join('')}</details>
  ${lines}</div><div class="buttons end swap-actions">${button('close',action?'保留当前计划':'返回')}
  ${action?'<button type="button" id="acceptChange" class="primary">'+esc(action)+'</button>':''}</div>`,'wide')
 $('#changeDetails').onclick=e=>{
  const control=e.target.closest('[data-locate]')
  if(control){modal.close();locate(control.dataset.locate)}
 }
 if(accept)$('#acceptChange').onclick=e=>busy(e.currentTarget,async()=>{
  const control=$('#acceptChange')
  await accept()
  if(control.isConnected)modal.close()
 })
}

export function lastChange(){
 const prior=plans.previous
 if(!prior)return ''
 const before=prior.plan
 const retained=sameOrder(before.targets,draft.targets)&&before.repeats===draft.repeats&&before.mode===draft.mode
 const config=retained&&!protectedPlan(before)&&draft.targets.length?
  draft.targets.length+' 路顺序、线路和 '+draft.repeats+' 遍设置已保留':scopeLabel(before)+' → '+scopeLabel(draft)
 const change=summarizeChange(before,draft,targetIndex())
 const message=change||'计划已替换。请重新预检。'
 const undo=protectedPlan(before)||protectedPlan(draft)?'恢复原计划':'撤销本次换题'
 return `<div id="setChange"><p>${esc(message)}</p><small>${esc(config)}</small>
  <div class="buttons">${button('checkChange','查看差异',null,'text')+button('undoSelection',undo,'back','text')}</div></div>`
}
