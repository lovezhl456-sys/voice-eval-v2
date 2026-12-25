import {api,dialog,modal,esc,chip,fail} from '../../ui.js'
import {showEvidence,sameMiss} from './evidence.js'
import {changedLetters} from '../../shared/text-diff.js'
import {batchCases} from '../batch-cases.js'

const endpoint='labels/materials/references'
const ready=r=>!!r.signature&&!r.notice&&!r.saved
const filters={
 all:['全部',()=>true],
 different:['与原集不同',r=>r.different],
 sameMiss:['两路一致仍有差异',sameMiss],
 sensitive:['数字或否定',r=>r.sensitive],
 flagged:['需留意',r=>r.caution||r.failure],
 skipped:['不可用',r=>r.notice]
}
const status=r=>r.saved?(r.saved.existing?'已复用':'已保存'):r.failure?'待重试':r.notice?'不可用':
 r.caution?'含字母':sameMiss(r)?'一致仍有差异':r.different?'有差异':r.existing>=0?'可复用':'与原集相符'
export async function compareReferences(records,refresh){
 if(!records.length||records.length>200)throw new Error('请分批勾选 1 至 200 份录音')
 dialog('核对原集文字',`<section id="refDesk">
  <p class="small">对照首次填入的预标和原集文字。支持 Easy-Turn 真人完整句、未完句及 HumDial 真人停顿、等待、转题、附和。</p>
  <div class="buttons refFilters" role="group" aria-label="按核对结果筛选"></div>
  <div class="refBody"><div class="refList" aria-label="原集录音"></div><div class="refFocus" tabindex="0"></div></div>
  <div class="spread refActions"><div class="buttons"><button id="refMatches">勾选当前相符项</button><button id="refClear" class="text">取消全部勾选</button></div><span id="refStatus" role="status"></span></div>
  <div class="spread refFooter"><span class="small">只另存或复用勾选的整段原文，来源为「依据原集」。保留预标，不计人工审核，不会发起评测。</span>
  <div class="buttons"><button id="refSave" class="primary">保存原集转写</button><button id="refCases" class="primary" hidden>预览识别题</button></div></div>
 </section>`,'listen refDialog')
 const root=modal.querySelector('#refDesk'),q=s=>root.querySelector(s)
 const live=()=>modal.open&&root.isConnected
 const list=q('.refList'),body=q('.refFocus'),tabs=q('.refFilters'),note=q('#refStatus')
 const submit=q('#refSave'),next=q('#refCases'),matches=q('#refMatches'),clear=q('#refClear')
 const rows=[],selected=new Set()
 let filter='all',focus=0,pending=true,changed=false
 const visible=()=>rows.filter(filters[filter][1])
 const saved=()=>rows.filter(r=>r.saved)
 const exact=()=>visible().filter(r=>ready(r)&&!r.different&&!r.caution)
 function controls(){
  for(const item of list.querySelectorAll('input'))item.checked=selected.has(Number(item.value))
  matches.disabled=pending||!exact().some(r=>!selected.has(r.i))
  clear.disabled=pending||selected.size===0
  submit.disabled=pending||!selected.size
  submit.hidden=saved().length>0&&!selected.size
  submit.textContent=selected.size?'确认并保存 '+selected.size+' 份':'保存原集转写'
  next.hidden=!saved().length
  next.disabled=pending||selected.size>0
  next.textContent='预览识别题 · '+saved().length
  const hidden=selected.size-visible().filter(r=>selected.has(r.i)).length
  const failed=rows.filter(r=>r.failure).length
  if(!pending)note.textContent=`已选 ${selected.size}${hidden?'（含筛选外 '+hidden+'）':''} · 已保存或复用 ${saved().length}${failed?' · 未保存 '+failed:''}`
 }
 function show(i,reveal){
  focus=i
  for(const b of list.querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.value)===focus))
  if(reveal)list.querySelector('button[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  showEvidence(body,rows[i])
 }
 function draw(){
  const active=visible(),sel=rows[focus]
  tabs.innerHTML=Object.entries(filters).map(([k,[label,test]])=>{
   const n=rows.filter(test).length
   return n||filter===k?`<button class="${k===filter?'selected':'ghost'}" aria-pressed="${k===filter}" value="${k}">${label} ${n}</button>`:''
  }).join('')
  list.innerHTML=active.map(r=>`<div class="refRow">
    <input type="checkbox" aria-label="使用 ${esc(r.title)} 的原文" value="${r.i}" ${ready(r)?'':'disabled'}>
    <button class="ghost" value="${r.i}"><span>${esc(r.title)}</span>${chip(status(r),r.saved?'green':r.different||r.notice||r.failure||r.caution?'amber':'')}</button>
   </div>`).join('')
  show(active.includes(sel)?focus:active[0]?.i,true);controls()
 }
 tabs.onclick=e=>{
  const b=e.target.closest('button')
  if(!b||pending)return
  filter=b.value;draw()
  tabs.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
 }
 list.onclick=e=>{
  const b=e.target.closest('button')
  if(b)show(Number(b.value),false)
 }
 list.onchange=e=>{
  const item=e.target,i=Number(item.value)
  if(!ready(rows[i])||pending)return
  if(item.checked)selected.add(i);else selected.delete(i)
  if(focus!==i)show(i,false)
  controls()
 }
 list.onkeydown=e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  const options=visible(),step=e.key==='ArrowDown'?1:-1,index=options.findIndex(r=>r.i===Number(e.target.value))+step
  if(!options[index])return
  e.preventDefault()
  const i=options[index].i;show(i,true)
  list.querySelector('button[value="'+i+'"]').focus({preventScroll:true})
 }
 matches.onclick=()=>{for(const r of exact())selected.add(r.i);controls()}
 clear.onclick=()=>{selected.clear();controls()}
 submit.onclick=async()=>{
  if(!selected.size||pending)return
  pending=true;root.inert=true
  const targets=rows.filter(r=>selected.has(r.i)&&ready(r))
  let done=0
  try{
   for(const r of targets){
    if(!live())break
    note.textContent=`正在核对版本并保存 ${++done} / ${targets.length}`
    changed=true
    try{
     r.saved=await api(endpoint,{id:r.id,version:r.version,signature:r.signature,confirmed:true})
     r.failure=''
     selected.delete(r.i)
    }catch(e){
     r.failure=e.message||'无法保存，请刷新核对'
     if(!r.saved)focus=r.i
    }
   }
  }finally{
   root.inert=false;pending=false
   if(live()){
    if(rows.some(r=>r.failure))filter='flagged'
    draw()
    if(!next.disabled&&!next.hidden)next.focus({preventScroll:true})
   }
  }
 }
 next.onclick=()=>{
  const items=saved().map(r=>({id:r.id,version:r.saved.version,batch:r.batch,positions:[r.saved.index]}))
  if(items.length&&!pending&&!selected.size)batchCases(items,()=>{},false,true).catch(fail)
 }
 modal.addEventListener('close',()=>{if(changed&&location.hash==='#labels')refresh()},{once:true})
 controls()
 for(let i=0;i<records.length;i+=20){
  note.textContent=`读取原集与预标 ${i} / ${records.length}`
  const part=records.slice(i,i+20)
  const result=await api(endpoint+'/preview',part.map(({id,version})=>({id,version})))
  if(!live())return
  if(result.length!==part.length||part.some((r,i)=>r.id!==result[i].id||r.version!==result[i].version))throw new Error('核对结果与选区不一致，请刷新重试')
  for(const [j,r]of result.entries())rows.push({...r,title:part[j].title,batch:part[j].batch,i:i+j,
   sensitive:r.different&&changedLetters(r.reference,r.prediction).sensitive})
 }
 pending=false
 focus=rows.find(sameMiss)?.i??rows.find(r=>r.different)?.i??0
 draw()
}
