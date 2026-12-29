import {app,api,esc,plans,draft,busy} from '../../ui.js'
import {planInput} from '../draft-store.js'
import {defaults,readGate} from '../../shared/gates.js'
import {currentKey,reader,initial,purposes} from './data.js'
import {samePreview} from './check.js'
import {picker,body,overview} from './panel.js'
import {compact,confirmNote,money,short} from './summary.js'
import {windowRows,loadTable} from './ledger.js'
import {choices,comparePlans,stageTrial} from './alternatives.js'

const outdated='计划、证据或预留已变化。请核对最新摘要，重新预检并确认。'
const numberOf=(data,wanted)=>Math.min(data.facts?.total||0,wanted??Infinity)
const failure=e=>'<p class="warn" role="alert">'+esc(e.message)+' 原草稿已保留。</p><button type="button" data-goal="refresh">重试</button>'
function identity(g){
 return {...g,originReference:g.originReference??g.reference,originCandidate:g.originCandidate??g.candidate}
}

// 页面、草稿设置和请求序号必须同时一致。观察截点不参与授权，也不触发取数。
export function mount(host,panel,replan,onFacts){
 const rev=app.revision
 const alive=()=>host.isConnected&&rev===app.revision
 const mini=host.querySelector('[data-mini]'),toggle=host.querySelector('[data-toggle]')
 const q=s=>panel.querySelector(s)
 const controls=q('[data-controls]'),output=q('[data-answers]')
 const read=reader()
 let goal=identity(plans.info.purpose||plans.info.referenceHint||initial(draft)),seq=0,key='',wanted=null,data,variants,catalog,pending,gateDirty=false
 // 观察窗口只参与来源进度的先后判断，不改变计划修订或提交授权。
 let windowRevision=0
 const number=()=>numberOf(data,wanted)
 const current=()=>alive()&&key===currentKey(draft,goal)
 const guard=()=>{const id=seq;return ()=>id===seq&&current()}
 function summary(){
  mini.innerHTML=compact(data,number())
  toggle.textContent=purposes[goal.kind]+' · 查看依据'
 }
 function options(){
  const active=document.activeElement
  const id=controls.contains(active)?active.id:''
  const kind=active?.dataset.kind
  controls.innerHTML=picker(goal,draft,catalog)
  if(id)q('#'+id)?.focus({preventScroll:true})
  else if(kind)q('[data-kind="'+kind+'"]')?.focus({preventScroll:true})
 }
 function render(){
  if(!data)return
  output.innerHTML=body(data,number())
  if(variants)q('#purposeChoices').innerHTML=choices(data,variants,number())
 }
 function sync(refresh=false){
  if(!alive())return
  const next=currentKey(draft,goal)
  if(!refresh&&next===key)return pending
  key=next;seq++
  const valid=guard()
  data=null;variants=null;gateDirty=false
  onFacts(null)
  host.dataset.status='loading'
  mini.innerHTML='<small role="status">正在核对题次与版本…</small>'
  output.innerHTML='<p role="status">正在核对已存证据与新发顺序…</p>'
  if(!panel.hidden)options()
  const source=goal
  pending=read(planInput(draft),source,refresh).then(result=>{
   if(!valid())return
   data=result
   onFacts(result.facts)
   summary()
   if(!panel.hidden)render()
   host.dataset.status=result.problems.length?'blocked':'ready'
  }).catch(error=>{
   if(!valid())return
   data=null
   onFacts(null)
   host.dataset.status='error'
   output.innerHTML=mini.innerHTML=failure(error)
  })
  return pending
 }
 async function catalogRead(){
  if(!app.admin||goal.kind==='formal'||catalog)return
  const valid=guard()
  try{
   const result=await api('plan/references')
   if(valid()&&!panel.hidden){catalog=result;options()}
  }catch(e){if(valid())q('[data-catalog]').innerHTML=failure(e)}
 }
 function choose(update){
  const g={...goal,...update}
  if(g.reference!==goal.reference||g.side!==goal.side||g.candidate!==goal.candidate)wanted=null
  plans.purpose(g);goal=g
  sync(true);catalogRead()
 }
 function open(){
  panel.hidden=false
  toggle.setAttribute('aria-expanded','true')
  options()
  if(data)render()
  catalogRead()
  panel.focus({preventScroll:true});panel.scrollIntoView({block:'start'})
 }
 function collapse(){
  panel.hidden=true
  toggle.setAttribute('aria-expanded','false')
  toggle.focus({preventScroll:true});toggle.scrollIntoView({block:'nearest'})
 }
 function changeWindow(n,field){
  if(!current()||!data?.view||!Number.isSafeInteger(n))return
  wanted=Math.min(data.facts.total,Math.max(0,n))
  for(const el of [q('#planCutoff'),q('#planSlider')])if(el!==field)el.value=wanted
  q('#planRows').innerHTML=windowRows(data.view,wanted)
  q('#goalSummary').innerHTML=overview(data,wanted)
  summary()
  if(variants){
   const box=q('#purposeChoices')
   const opened=[...box.querySelectorAll('details')].map(x=>x.open)
   box.innerHTML=choices(data,variants,wanted)
   box.querySelectorAll('details').forEach((x,i)=>x.open=opened[i])
  }
 }

 // 重新取回原始投递、列、费用、意见、留出依据。只要有变化，就不沿用旧结论或确认。
 async function verify(input,p){
  const valid=guard()
  const wait=pending
  await wait
  if(!valid())throw Error(outdated)
  if(gateDirty)throw Error('门槛还未应用，请先核对或恢复默认门槛。')
  if(!data||input&&!data.facts)throw Error('可判范围尚未就绪，请先重新核对或重试。')
  const prior=data
  let latest
  try{latest=await read(planInput(draft),goal,true)}
  catch(e){
   if(valid())sync(true)
   throw e
  }
  if(!valid()||gateDirty)throw Error(outdated)
  if(latest.facts?.revision!==prior.facts?.revision||latest.reference?.revision!==prior.reference?.revision||
    p&&!samePreview(input,latest.facts,p)){
   sync(true)
   throw Error(outdated)
  }
  return confirmNote(latest,numberOf(latest,wanted))
 }
 async function action(name){
  if(name==='collapse'){collapse();return}
  if(name==='refresh'){
   catalog=null;q('[data-catalog]').replaceChildren()
   sync(true)
   if(!panel.hidden)catalogRead()
   return
  }
  if(name==='unlink'){choose({reference:'',first:false});return}
  if(name==='defaults'){choose({gate:defaults()});return}
  if(!current()||!data)return
  const valid=guard()
  if(name==='progress'){
   const area=q('#sourceProgress'),request=++windowRevision
   const latest=()=>request===windowRevision&&valid()&&area.isConnected
   try{
    const progress=await api('plan/progress?job='+encodeURIComponent(goal.anchor))
    if(!latest())return
    if(progress.job!==goal.anchor||!Number.isSafeInteger(progress.finished)||progress.finished<0||progress.finished>progress.total)
     throw Error('未取得本次来源的有效进度。')
    changeWindow(progress.finished)
    area.textContent='来源任务 '+short(progress.job)+' 已新发 '+progress.finished+'/'+progress.total+' 通。'+
      (progress.finished>number()?'当前方案只显示前 '+number()+' 通。':'')+
      '有实付记录 '+progress.priced+' 通，已知合计 '+money(progress.known)+'，另有 '+(progress.finished-progress.priced)+' 通费用未知。'
   }catch(e){if(latest())area.textContent=e.message+' 可重新代入。'}
  }
  if(name==='alternatives'){
   const box=q('#purposeChoices')
   box.innerHTML='<p role="status">核对各份题单的实际新发和预留…</p>'
   try{
    const records=await comparePlans(data)
    if(!valid()||!box.isConnected)return
    variants=records
    box.innerHTML=choices(data,records,number())
    box.scrollIntoView({block:'nearest'})
   }catch(e){
    if(valid())box.innerHTML='<p class="warn">'+esc(e.message)+' 请重新比较。原题单已保留。</p>'
   }
  }
 }
 function click(e){
  const el=e.target.closest('button')
  if(!el)return
  const {kind,goal:op,trial,cut}=el.dataset
  if(kind&&(kind!==goal.kind||!plans.info.purpose))choose({kind})
  if(op)busy(el,()=>action(op))
  if(cut!=null){windowRevision++;changeWindow(Number(cut))}
  if(trial&&variants&&current()){
   const item=variants.find(x=>x.key===trial)
   if(item)stageTrial(data,item,guard(),verify,replan)
  }
 }
 panel.onclick=click
 mini.onclick=click
 panel.onchange=e=>{
  const {value,dataset:{setting}}=e.target
  if(!setting)return
  if(setting==='reference'){
   const ref=catalog?.batches.find(j=>j.id===value)
   choose({reference:value,anchor:goal.originReference?goal.anchor:value,candidate:'B',side:ref?.targets.length>1?goal.side:'a',reverse:false,first:false})
  }else choose({[setting]:setting==='reverse'?value==='1':value})
 }
 panel.oninput=e=>{
  const t=e.target
  if(t.id==='planCutoff'||t.id==='planSlider'){
   windowRevision++
   if(t.validity.valid)changeWindow(t.valueAsNumber,t)
  }else if(t.form?.id==='gateTrial'){
   gateDirty=true
   q('#gateDirty').textContent='门槛待应用，当前仍显示上次核对。'
  }
 }
 panel.addEventListener('focusout',e=>{if(e.target.id==='planCutoff'&&data)e.target.value=number()})
 panel.onsubmit=e=>{
  e.preventDefault()
  if(e.target.id==='gateTrial'){
   choose({gate:readGate(e.target)})
   pending.then(()=>q('#purposeGate summary')?.focus())
  }
 }
 panel.addEventListener('toggle',e=>{
  const lazy=e.target.querySelector('[data-lazy]')
  if(e.target.open&&lazy&&data?.view)loadTable(lazy,data.view)
 },true)
 toggle.onclick=()=>panel.hidden?open():collapse()
 sync()
 return {sync:()=>sync(),open,verify}
}
