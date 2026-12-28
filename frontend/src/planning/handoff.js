import {app,draft,plans,routes} from '../ui.js'
import {hasPlan,protectedPlan} from './draft-store.js'
import {targetIndex} from './catalog.js'

export function scopeLabel(p){
 const text=[]
 if(p.mode==='INBOUND')text.push('接听下一通来电')
 else text.push(p.samples.length+' 题',routes[p.mode]||'未知线路',p.repeats+' 遍')
 if(p.basis)text.push('原 '+p.basisSlot+' 版基线')
 if(p.selection)text.push((p.selection.job===p.basis?'指定':'补跑')+' '+p.selection.runs.length+' 通')
 if(p.targets.length)text.push(p.targets.length+' 个版本')
 return text.join(' · ')
}
export function reportPath(p){
 const job=p.selection?.job||p.basis
 if(!job)return ''
 const follow=job===p.basis&&/^[B-E]$/.test(p.basisSlot)
 return 'report/'+job+(follow?'/all?vs='+p.basisSlot:'')
}
export function versionNames(p){
 const catalog=targetIndex()
 return p.targets.map((id,i)=>{
  const t=catalog.get(id)
  return String.fromCharCode((p.basis?66:65)+i)+' · '+(t?t.name+' / '+t.revision:'原版本缺失')
 }).join('，')||'待选系统'
}
export function releaseNote(p){
 const lost=[]
 if(p.mode==='INBOUND')lost.push('接听下一通来电的条件')
 if(p.basis)lost.push('原 '+p.basisSlot+' 版基线')
 if(p.selection)lost.push(p.selection.runs.length+' 通指定投递及原遍次限制')
 if(p.targets.length)lost.push('原版本选择')
 return lost.length?'不再沿用'+lost.join('、')+'。':''
}
export function replacementNote(){
 if(!hasPlan(draft))return ''
 return '将替换尚未提交的草稿（'+scopeLabel(draft)+'）。'+(protectedPlan(draft)?releaseNote(draft):'')+'提交前可恢复原计划。'
}
export function confirmReplacement(message){
 return !hasPlan(draft)||window.confirm(message+'\n'+replacementNote()+'不沿用预算和发送授权。')
}
// 每个入口只在自身核对完成后交接。来源用固定说明，不把报告内容或筛选词复制进草稿。
export function applyDraft(data,info){
 plans.replace(data,info)
 app.previousTargets=null
}
export function loadDraft(data,origin,name='auto',purpose=null){
 // 单纯沿用报告题目时，只提供来源提示。没有明确选择目的之前不读取报告或增加确认。
 const hint=purpose?.onDemand?'referenceHint':'purpose'
 if(purpose){
  const {onDemand,...settings}=purpose
  applyDraft(data,{origin,name,[hint]:settings})
 }else applyDraft(data,{origin,name})
}

export function watchDraft(){
 const rev=app.revision,version=plans.revision
 return ()=>rev===app.revision&&version===plans.revision
}
