import {app,plans,draft,requestId,button,go,esc} from '../ui.js'
import {hasPlan,protectedPlan,sameOrder} from './draft-store.js'
import {difference,selectionFor,summarizeChange} from './selection-change.js'
import {sampleIndex,targetIndex,conflicts} from './catalog.js'
import {applyDraft,releaseNote,scopeLabel} from './handoff.js'
import {showDifferences} from './changes.js'

export function beginEdit(fresh=false){
 const token=!fresh&&history.state?.choice||requestId()
 if(token!==history.state?.choice)history.replaceState({...history.state,choice:token,choiceView:null},'')
 let item=plans.begin(token)
 const {base,info}=item
 const special=protectedPlan(base),exists=hasPlan(base)
 const stale=()=>!plans.current(item)
 const same=()=>sameOrder(base.samples,item.ids)&&(!item.group||info.group===item.group)
 function change(ids,group=null){
  if(ids.length>400)throw Error('合计 '+ids.length+' 题，一次最多 400 题。请缩小筛选范围。')
  item=plans.stage(item,ids,group)
 }
 function preview(){
  const {ids,group,originGroup}=item
  const preset=group&&app.sets.find(g=>g.id===group)
  const nextInfo=originGroup?{...info,group:originGroup}:info
  try{
   if(group&&!preset)throw Error('暂选题组已失效，请重新选择。')
   if(same()&&!special)return {plan:base,info}
   return selectionFor(base,nextInfo,ids,preset,sampleIndex())
  }catch(error){
   return {plan:{...base,samples:ids},problem:error.message}
  }
 }
 function back(){
  plans.cancel(token)
  app.focusPlan=true
  go('new')
 }
 function check(locate){
  const {plan,problem}=preview()
  showDifferences(base,plan,locate,{title:'原计划与暂选',to:'暂选',notice:problem||(special?releaseNote(base):'')})
 }
 function apply(locate){
  if(stale())throw Error('原计划已变化，请按当前计划重新选题。')
  const {plan,info,problem}=preview()
  if(problem||!plan.samples.length)throw Error(problem||'至少选择一题。')
  const commit=()=>{
   if(stale())throw Error('来源计划已更新，请先核对差异。')
   applyDraft(plan,info)
   plans.cancel(token)
   app.focusPlan=true
   go('new')
  }
  if(!special){commit();return}
  showDifferences(base,plan,locate,{title:'核对并另建普通评测',to:'待确认的普通评测',
   notice:releaseNote(base)+'将按直接回放一遍另建。请重新选系统、预检并授权，提交前可恢复原计划。',
   action:'另建 '+plan.samples.length+' 题普通评测',accept:commit})
 }
 function summary(newCount){
  const n=item.ids.length,original=base.samples.length
  if(stale())return `<div role="alert"><strong>来源草稿已变化</strong><p>原来 ${original} 题，暂选 ${n} 题。当前为${esc(scopeLabel(draft))}，旧暂选不能覆盖当前计划。</p></div>
   <div class="buttons">${button('checkSource','核对来源变化')+button('cancelPick','返回当前计划')+button('restartPick','按当前计划重选',null,'primary')}</div>`
  const {plan,problem}=preview()
  const disabled=!n||problem
  const issues=n&&!problem?conflicts(plan):[]
  const d=difference(base.samples,item.ids)
  const message=summarizeChange(base,plan,targetIndex(),d,false)
  const changes=['移出 '+d.removed.length+' 题','新增 '+d.added.length+' 题']
  if(d.reordered.length)changes.push('顺序变化 '+d.reordered.length+' 题')
  const highlight=message||(!same()&&original?changes.join(' · '):'')
  const count=exists?`<strong>正在调整选题</strong>　原计划 ${original} 题　·　暂选 <b>${n} 题</b>`:`<strong>已选 ${n} 题</strong>`
  const label=special?'核对并另建普通评测':exists?(same()?'保留原计划并返回':'应用 '+n+' 题并返回'):'评测已选'
  const warning=!n?(exists?'暂选为空，原计划保留。':''):problem||issues[0]
  const cancel=special?(base.mode==='INBOUND'?'返回原接听任务':base.selection&&base.selection.job!==base.basis?'返回原补跑':'返回原复测'):'取消修改'
  return `<div id="editSummary" role="status">${count}${highlight?'<p>'+esc(highlight)+'</p>':''}
   ${warning?'<p class="warn">'+esc(warning)+'</p>':''}</div>
   <div class="buttons pick-tools">${button('pickAll','全选筛选结果（新增 '+newCount+' 题）',null,'text')+button('clearPick','清空暂选',null,'text')}
   ${disabled?'':button('saveSet','保存为题集',null,'text')}</div>
   <div class="buttons pick-actions">${exists?button('checkPick','查看差异',null,'text')+button('cancelPick',cancel):n?button('cancelPick','取消选题'):''}
   ${disabled?'<button type="button" class="primary" disabled>'+label+'</button>':button('evaluate',label,'arrow','primary')}</div>`
 }
 return {get ids(){return item.ids},base,exists,stale,summary,change,check,apply,back,
  compareSource:()=>showDifferences(base,draft,null,{title:'来源与当前计划',from:'暂选的来源',to:'当前计划',notice:'请以当前计划为准，取消旧暂选或按当前计划重选。'}),
  discard:()=>plans.cancel(token)}
}
