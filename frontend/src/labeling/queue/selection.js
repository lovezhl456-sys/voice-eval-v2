import {selectionSummary} from './work.js'
import {$,button} from '../../ui.js'

const limit=200

// 表头仍代表全部筛选结果。只改变一页、移除筛选外或缩减到上限，都需明确点选。
export function selectionTools(records,visible,selectable,shown,selected,slice,draw){
 const onPage=new Set(shown.map(r=>r.id)),current=selectable.filter(r=>onPage.has(r.id))
 const pagePick=$('#pickLabelPage'),first=$('#pickLabelFirst')
 const repaint=(id='labelAll')=>{
  draw()
  document.getElementById(id)?.focus({preventScroll:true})
 }
 if(pagePick)pagePick.onclick=()=>{
  const all=current.length&&current.every(r=>selected.has(r.id))
  for(const r of current)if(all)selected.delete(r.id);else selected.add(r.id)
  repaint('pickLabelPage')
 }
 if(first)first.onclick=()=>{
  for(const r of selectable.slice(0,limit))selected.add(r.id)
  repaint()
 }
 return ()=>{
  const hidden=selected.size-visible.filter(r=>selected.has(r.id)).length
  const overflow=selected.size>limit
  $('#labelCount').textContent='显示 '+visible.length+' 份 · 已选 '+selected.size+' 份'+(hidden?'（含筛选外 '+hidden+' 份）':'')
  for(const k of ['sampleLabels','batchLabels','reviewSelected','convertSelected']){
   const btn=$('[data-act="'+k+'"]')
   btn.disabled=!selected.size||overflow
   btn.title=overflow?'单次最多 200 份，请缩小勾选范围':''
  }
  $('[data-act="clearLabels"]').disabled=!selected.size
  if(pagePick){
   pagePick.disabled=!current.length
   pagePick.textContent=current.length&&current.every(r=>selected.has(r.id))?'取消本页勾选':'勾选本页 · '+current.length
  }
  if(first)first.hidden=selectable.length<=limit||selected.size>0
  const items=records.filter(r=>selected.has(r.id)),queue=items.filter(r=>r.differences>0)
  selectionSummary(items,overflow)
  const canCheck=items.some(r=>r.sourceId?.startsWith('material:')&&r.lang==='zh')
  const bar=$('#textPriority')
  bar.hidden=!overflow&&!hidden&&slice!=='differences'&&!queue.length&&!canCheck
  if(!bar.hidden){
   let note=queue.length?'将校对勾选录音中的 '+queue.reduce((n,r)=>n+Number(r.differences),0)+' 处分歧。':
    canCheck?'已预标的公开原声可对照原集文字。':'勾选有分歧的录音可以连续校对。'
   if(hidden)note='操作包括筛选外的 '+hidden+' 份录音。'
   if(overflow)note='已选 '+selected.size+' 份，单次最多处理 '+limit+' 份。'
   const focus=bar.contains(document.activeElement)?document.activeElement:null
   bar.innerHTML=`<span role="status">${note}</span><div class="buttons">
    ${hidden?'<button type="button" id="removeHidden">移除筛选外 '+hidden+' 份</button>':''}
    ${overflow?'<button type="button" id="keepFirst">保留先勾选的 '+limit+' 份</button>':''}
    ${canCheck&&!overflow?button('referenceSelected','核对原集','wave'):''}
    ${queue.length&&!overflow?button('proofSelected','连续校对 · '+queue.length+' 份','ear'):''}</div>`
   if(hidden)$('#removeHidden').onclick=()=>{
    const keep=new Set(visible.map(r=>r.id))
    for(const k of selected)if(!keep.has(k))selected.delete(k)
    repaint()
   }
   if(overflow)$('#keepFirst').onclick=()=>{
    for(const k of [...selected].slice(limit))selected.delete(k)
    repaint()
   }
   if(focus)(focus.id?document.getElementById(focus.id):bar.querySelector('[data-act="'+focus.dataset.act+'"]'))?.focus({preventScroll:true})
  }
  const all=$('#labelAll')
  if(all){
   all.checked=!!selectable.length&&selectable.every(r=>selected.has(r.id))
   all.indeterminate=!all.checked&&selectable.some(r=>selected.has(r.id))
  }
 }
}
