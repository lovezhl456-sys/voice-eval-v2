import {opinionKey} from './eligibility.js'
import {button} from './queue.js'
import {activePoint} from './facts.js'
import {esc} from '../../../ui.js'

// 未保存表单只在当前核对窗口存活。切侧保留本题输入，证据变化时要求使用者选择。
export const editKey=(s,rule)=>rule?'rule:'+s.turn:'mark:'+s.side+':'+s.turn
function revision(c,t,rule){
 return rule?JSON.stringify([c.item.row.sample,c.item.row.fingerprint,t.turn,t.rule?.revision||0]):opinionKey(c,t)
}
function apply(form,fields){
 for(const el of form.elements)if(el.name){
  if(el.type==='checkbox')el.checked=!['append','heard','confirmed'].includes(el.name)&&fields[el.name]==='on'
  else if(Object.hasOwn(fields,el.name))el.value=fields[el.name]
 }
}
export function discard(s){
 if(!s.edits.size&&!s.semanticDirty&&!s.saving)return true
 if(!confirm(s.saving?'保存结果尚未核实，离开后请重新读回。仍要离开本题？':'本题还有未保存的内容。离开将放弃这些修改，继续吗？'))return false
 s.edits.clear();s.semanticDirty=false
 return true
}
export function track(s,form,rule){
 const {c,t}=activePoint(s)
 const key=editKey(s,rule),version=revision(c,t,rule)
 const undo=document.createElement('button')
 undo.type='button';undo.className='ghost';undo.hidden=!s.edits.has(key)
 undo.textContent=rule?'放弃未保存要点':'放弃本侧修改'
 undo.onclick=()=>{
  if(!confirm('放弃当前表单未保存的修改？'))return
  s.edits.delete(key)
  s.render(rule?'#ixRule summary':'#pairOpinion select')
 }
 form.after(undo)
 const change=()=>{
  undo.hidden=false
  s.edits.set(key,{version,fields:Object.fromEntries(new FormData(form)),turn:t.turn,
   rule:t.rule?.revision||0,opinion:t.last?.revision||0,source:c.current?.id||'',judge:t.judge?.id||''})
 }
 form.oninput=change
 const saved=s.edits.get(key)
 if(!saved)return
 if(rule)form.closest('details').open=true
 if(saved.version===version){apply(form,saved.fields);return}
 const old=saved.rule,latest=t.rule?.revision||0
 const diff=['要点 v'+old+' → v'+latest]
 if(!rule){
  diff.push('意见 v'+saved.opinion+' → v'+(t.last?.revision||0))
  if(saved.source!==(c.current?.id||''))diff.push('定位依据变化')
  if(saved.judge!==(t.judge?.id||''))diff.push('判断依据变化')
 }
 undo.hidden=true
 choose(form,saved.fields,diff,change,()=>s.edits.delete(key))
}

export function choose(form,fields,diff,onRestore,onDrop){
 form.inert=true
 const message=document.createElement('div')
 message.className='pr-alert';message.setAttribute('role','alert')
 message.innerHTML='原输入尚未提交。'+diff.join(' · ')+
  '<details><summary>查看本页未提交内容</summary><p>'+esc(Object.values(fields).filter(Boolean).join(' · '))+'</p></details>'+
  button('restoreDraft','已核对，载入原输入')+button('dropDraft','放弃原输入')
 form.before(message)
 message.onclick=e=>{
  const op=e.target.closest('button')?.dataset.pair
  if(!op)return
  e.stopPropagation()
  message.remove();form.inert=false
  if(op==='restoreDraft'){apply(form,fields);onRestore()}
  else onDrop()
  form.querySelector('input,select')?.focus()
 }
}
