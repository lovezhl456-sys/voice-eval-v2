import {dialog,modal,esc,rows as table} from '../../ui.js'
import {download} from '../../shared/export.js'
import {summarize,approved,extraGroups,gaps,missingKey,urgent,risk,caption,normal,status,rank} from './evidence.js'

const ranges={全部:r=>true,要求实答:r=>r.source.reply,只核时序:r=>!r.source.reply}
const yn=v=>v?'是':'否'
const length=ms=>ms>=60000?Math.floor(ms/60000)+' 分 '+((ms%60000)/1000).toFixed(1)+' 秒':(ms/1000).toFixed(1)+' 秒'

function checklist(items){
 const head=['工作台选区','标注版本','片段序号','动作','需要实答','起点毫秒','终点毫秒','已有关联','状态',
  '优先复听','录音提示','证据待补','关键要点待补','非空引用数','核准修订','最近回执美元']
 const lines=[...items].sort((a,b)=>rank(a)-rank(b)).map(r=>{
  const {source:s,task:t}=r,ref=r.versions[0]?.reference||t?.suggestion
  return [s.pin.key,s.pin.version,s.pin.index+1,caption(r),yn(s.reply),s.request.fromMs,s.request.toMs,
   yn(s.linked),status(r),yn(urgent(r)),yn(risk(r)),yn(gaps(r).length),s.reply?yn(missingKey(r)):'不适用',
   ref?Object.keys(ref.anchors).length:'',r.versions[0]?.revision||'',t?.nanoUsd==null?'':(t.nanoUsd/1e9).toFixed(9)]
 })
 download('语义标注核对清单',[head,...lines],true)
}
export function report(items,select){
 const all=summarize(items)
 const body=Object.entries(ranges).map(([name,test])=>{
  const v=summarize(items.filter(test))
  return '<tr>'+[name,v.total,v.drafted,v.source,v.gap,v.overlap,v.urgent,v.normal,v.approved].map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>'
 }).join('')
 const buttons=Object.entries(extraGroups).map(([k,[label,test]])=>{
  const n=items.filter(test).length
  return `<button type="button" data-jump="${k}" class="${k==='urgent'?'primary':'secondary'}" ${n?'':'disabled'}>${label} · ${n}</button>`
 }).join('')
 dialog('本批语义核对',`<section class="semSummary">
   <p>按录音用途和搜索范围统计 ${all.total} 题，包含本页各状态。统计取打开时的进度。</p>
   <div class="semTally"><b>${all.urgent} 题优先复听</b><span>原速播放约 ${length(all.audioMs)}，不含判断与编辑时间</span></div>
   <p>未核准题中，选区有提示 ${all.source} 题，证据待补 ${all.gap} 题，其中 ${all.overlap} 题同时命中。优先复听只计一次。</p>
   ${table(['检查范围','题数','已起草','选区提示','待补证据','重叠','优先复听','常规复核','已核准'],body)}
   <p class="small">常规复核只计有草稿、未命中两类提示且尚未核准的题目。未起草与处理中可能未分到队列。草稿有引用不代表回答正确。</p>
   <div class="buttons">${buttons}</div>
   <div class="spread"><span class="small">清单按优先级排列，只含选区指纹、状态、坐标和回执等信息，不含音频、转写、题名或判据正文。</span>
   <button type="button" id="semExport" class="secondary" ${items.length?'':'disabled'}>导出核对清单</button></div>
 </section>`,'wide')
 for(const b of modal.querySelectorAll('[data-jump]'))b.onclick=()=>{if(select(b.dataset.jump))modal.close()}
 modal.querySelector('#semExport').onclick=()=>checklist(items)
}
