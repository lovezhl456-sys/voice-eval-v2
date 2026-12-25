import {app,main,$,api,esc,link,chip,go,empty,title,options,date} from '../../ui.js'
import {download} from '../../shared/export.js'
import {changedLetters} from '../../shared/text-diff.js'
import {sameMiss,showEvidence} from './evidence.js'

const rate=(a,b)=>b?(100*a/b).toFixed(2)+'%':'—'
const filters={
 all:['全部',()=>true],
 miss:['与原集不同',r=>r.different],
 missed:['两路一致仍有差异',sameMiss],
 sensitive:['数字或否定',r=>r.sensitive],
 disagree:['两路有分歧',r=>r.crossCheck==='different'],
 worse:['新增偏差',r=>r.change==='新增偏差'],
 fixed:['恢复相符',r=>r.change==='恢复相符'],
 skipped:['无法核对',r=>!!r.notice]
}
function material(row,index){
 const {prediction,first}=row,score=prediction?.score
 if(!score)return {...row,index}
 const different=score.edits>0
 const change=!first?'':first.score.edits?(different?'仍有差异':'恢复相符'):(different?'新增偏差':'持续相符')
 return {...row,score,index,change,different,prediction:prediction.text,starts:prediction.starts,crossCheck:prediction.check,
  notation:prediction.notation,sensitive:different&&changedLetters(row.reference,prediction.text).sensitive,
  summary:`编辑 ${score.edits} 次 / 原文 ${score.length} 字 · ${row.uploaded?'上传录音与原集音轨一致':'由公开基准建档'}`}
}

function indicators(rows){
 const valid=rows.filter(r=>r.score),same=valid.filter(r=>!r.different)
 const edits=valid.reduce((n,r)=>n+r.score.edits,0),letters=valid.reduce((n,r)=>n+r.score.length,0)
 const agree=valid.filter(r=>r.crossCheck==='agree')
 const again=valid.filter(r=>r.first)
 const cards=[
  ['可核对',valid.length+' / '+rows.length,'无法核对 '+(rows.length-valid.length)+' 份'],
  ['整条相符',valid.length?same.length+' / '+valid.length:'—','相符率 '+rate(same.length,valid.length)],
  ['字符错误率',rate(edits,letters),letters?'编辑 '+edits+' 次 / 原文 '+letters+' 字':'没有可计分文字'],
  ['两路一致仍有差异',agree.length?agree.filter(sameMiss).length+' / '+agree.length:'—',agree.length?'分母为两路一致的录音':
    valid.some(r=>r.crossCheck==='different')?'可对照的录音均有分歧':'没有完整的双路对照']
 ]
 const repeated=again.length?`同录音可回查首次预标 ${again.length} 份，恢复相符 ${again.filter(r=>r.change==='恢复相符').length} 份，新增偏差 ${again.filter(r=>r.change==='新增偏差').length} 份。`:''
 return `<div class="effectStats">${cards.map(([name,value,note])=>`<div><span>${name}</span><b>${value}</b><small>${note}</small></div>`).join('')}</div>
  <div class="effectBasis small">${repeated}按本次提交逐份统计，拼接机器片段，忽略标点和大小写。无法核对的录音不进分母。原文也可能有误。</div>`
}

function exportStats(rows){
 const cells=rows.map(r=>[r.index+1,r.state,r.score?'可核对':'无法核对',r.score?(r.uploaded?'同音轨':'已绑定'):'',
  r.score?r.different?'有差异':'相符':'',r.score?.edits,r.score?.length,r.crossCheck,r.first?.score.edits,r.change,
  r.notation?'数字逐位写法':r.sensitive?'涉及数字或否定':''])
 download('预标效果-'+new Date().toISOString().slice(0,10),[
  ['批内序号','任务状态','核对情况','依据','整条对照','本次编辑次数','参考字符数','两路对照','首次编辑次数','与首次比较','复听提示'],...cells
 ],true)
}

export async function effect(task,rev){
 const back=link('labels','标注库','back','ghost')
 const heading=title('预标效果','以原集文字核对本机预标。只读查看，保留原标注和评测分数。',back)
 if(!app.originalRecordings){main.innerHTML=heading+empty('原集未启用','需要公开基准和已有本机预标。');return}
 const data=await api('labels/prelabel/effect'+(task?'?task='+encodeURIComponent(task):''))
 if(rev!==app.revision)return
 if(!data.batches.length){main.innerHTML=heading+empty('暂无本机预标','先为已获授权的中文评测原声做一次本机预标。',link('labels/originals','选现有原声'));return}
 const rows=data.rows.map(material)
 const choices=Object.fromEntries(data.batches.map(b=>[b.task,date(b.created)+' · '+b.title+' · 完成 '+b.completed+'/'+b.total+
  (b.elapsed==null?'':' · 用时 '+(b.elapsed/1000).toFixed(1)+' 秒（含排队）')]))
 main.innerHTML=heading+`<section class="panel" id="effectDesk">
  <div class="effectTop"><label>预标提交<select id="effectBatch">${options(choices,data.task)}</select></label>
  <button type="button" id="effectRefresh" class="text">更新结果</button>
  <button type="button" id="effectDownload" title="只含批内序号和统计，不含原文、音频或标识">导出全批统计</button></div>
  ${indicators(rows)}
  <div class="spread effectBar"><div class="buttons refFilters" role="group" aria-label="按预标效果筛选"></div>
   <span class="small">↑ ↓ 切换录音</span></div>
  <div class="refBody"><div class="refList" aria-label="本次预标录音"></div><div class="refFocus" tabindex="0"></div></div>
 </section>`
 const list=$('#effectDesk .refList'),body=$('#effectDesk .refFocus'),tabs=$('#effectDesk .refFilters')
 const prior=history.state?.effect?.task===data.task?history.state.effect:{}
 let chosen=rows.find(r=>r.id===prior.id)||rows.find(sameMiss)||rows.find(r=>r.different)||rows.find(r=>r.score)||rows[0],visible=[]
 $('#effectBatch').onchange=e=>go('labels/effect/'+e.target.value)
 $('#effectRefresh').onclick=()=>go('labels/effect/'+data.task)
 $('#effectDownload').onclick=()=>exportStats(rows)
 function focus(r,fromKey=false){
  chosen=r
  history.replaceState({...history.state,effect:{task:data.task,id:r.id,filter:tabs.querySelector('[aria-pressed=true]').value}},'')
  for(const btn of list.querySelectorAll('button')){
   const selected=btn.value===String(r.index)
   btn.setAttribute('aria-pressed',String(selected))
   btn.tabIndex=selected?0:-1
   if(selected){if(fromKey)btn.focus({preventScroll:true});btn.scrollIntoView({block:'nearest'})}
  }
  showEvidence(body,{...r,sourceVersion:r.version})
  if(r.first){
   body.insertAdjacentHTML('beforeend',`<div class="effectFirst">${chip(r.change,r.change==='新增偏差'?'amber':'blue')}
    <span>同一录音首次预标 · 编辑 ${r.first.score.edits} 次</span><p>${esc(r.first.text)}</p></div>`)
  }
 }
 function filter(key){
  visible=rows.filter(filters[key][1])
  for(const b of tabs.querySelectorAll('button')){
   b.setAttribute('aria-pressed',String(b.value===key));b.className=b.value===key?'selected':'ghost'
  }
  list.innerHTML=visible.map(r=>`<div class="refRow"><button value="${r.index}" type="button" class="ghost">
   <span title="${esc(r.title)}">${r.index+1} · ${esc(r.number||r.title)}</span>
   ${chip(r.notice?'无法核对':r.different?'编辑 '+r.score.edits+' 次':'相符',r.notice||r.different?'amber':'green')}</button></div>`).join('')
  focus(visible.includes(chosen)?chosen:visible[0])
 }
 for(const [key,[label,test]]of Object.entries(filters)){
  const count=rows.filter(test).length
  if(count)tabs.insertAdjacentHTML('beforeend',`<button type="button" value="${key}">${label} ${count}</button>`)
 }
 tabs.onclick=e=>{const b=e.target.closest('button');if(b)filter(b.value)}
 list.onclick=e=>{const b=e.target.closest('button');if(b)focus(rows[+b.value])}
 list.onkeydown=e=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  e.preventDefault()
  const pos=visible.indexOf(chosen)
  const at=e.key==='Home'?0:e.key==='End'?visible.length-1:pos+(e.key==='ArrowDown'?1:-1)
  focus(visible[Math.max(0,Math.min(visible.length-1,at))],true)
 }
 filter([...tabs.querySelectorAll('button')].some(b=>b.value===prior.filter)?prior.filter:'all')
}
