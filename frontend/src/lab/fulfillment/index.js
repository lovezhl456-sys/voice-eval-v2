import {api,app,main,esc,link,date,options,chip,icon} from '../../ui.js'
import {editor,editStep} from './editor.js'
import {moveStep} from './sequence.js'
import {assessment,eventTable,readOnlyContext} from './evidence.js'

function rules(scene){
 if(!scene)return '<p>未能匹配已有场景，请回到原对练核对。</p>'
 const list=items=>'<ul>'+items.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>'
 return `<details class="fuRules">
  <summary>${esc(scene.goal)}<b>核对规则 · v${scene.version}</b></summary>
  <div class="fuColumns">
   <div><h3>必须满足</h3>${list(scene.required)}</div>
   <div><h3>禁止行为</h3>${list(scene.forbidden)}</div>
  </div>
 </details>`
}

function picker(catalog){
 const names=Object.fromEntries(catalog.scenarios.map(s=>[s.id,s.name]))
 const jobs=Object.fromEntries(catalog.history.map((h,i)=>[h.id,(i+1)+' · '+(names[h.scenario]||'未匹配场景')+' · '+date(h.created)]))
 const choices=catalog.scenarios.map(s=>
  `<button type="button" data-fu-scene="${esc(s.id)}">${esc(s.name)}</button>`).join('')
 return `<div class="fuRow fuPicker">
  <div class="buttons" role="group" aria-label="选择沙箱场景">${choices}</div>
  <div class="buttons">
   <select data-fu-job aria-label="查看对练记录" ${catalog.history.length?'':'disabled'}>
    <option value="">${catalog.history.length?'查看原对练证据':'暂无对练记录'}</option>${options(jobs,'')}
   </select>${link('duplex','双 AI 对练','arrow','text')}
  </div>
 </div>`
}

function showSaved(root,catalog,result,input){
 const scene=catalog.scenarios.find(s=>s.id===result.scenario)
 root.innerHTML=`<div class="fuRow"><h2>${esc(scene?.name||'未匹配场景')} ${chip(result.source==='LAB'?'对练只读':'沙箱存档','blue')}</h2>
  ${result.source==='LAB'?link('validation/fulfillment','回到沙箱','back','text'):''}</div>
  ${scene&&scene.version!==result.version?'<p>历史规则版本与当前不同，请按存档的逐项核对结果复查。</p>':rules(scene)}
  <div class="fuColumns">
   ${readOnlyContext(result,input,catalog)}${assessment(result)}
  </div>
  ${eventTable(result,scene,catalog)}`
}

function newDraft(preset){
 return {preset,input:preset.input,custom:false}
}

function sandbox(root,catalog,enableSave,alive){
 const drafts=new Map()
 let scene, draft, revision=0
 root.innerHTML=picker(catalog)+`<div data-fu-rules></div>
  <div class="fuColumns">
   <section data-fu-editor></section>
   <div data-fu-result aria-live="polite"></div>
  </div>
  <div data-fu-events></div>`
 const get=selector=>root.querySelector(selector)
 const form=get('[data-fu-editor]'),result=get('[data-fu-result]'),events=get('[data-fu-events]')
 const buttons=root.querySelectorAll('[data-fu-scene]')

 function renderForm(focus){
  const scroll=form.querySelector('.fuSteps')?.scrollTop||0
  form.innerHTML=editor(draft,scene,catalog)
  if(!focus)return
  form.querySelector('.fuSteps').scrollTop=scroll
  const control=form.querySelector(focus)||form.querySelector('[data-fu-add]')
  control.focus({preventScroll:true})
  if(control.closest('.fuSteps'))control.scrollIntoView({block:'nearest'})
 }

 function resetResult(){
  revision++
  enableSave(null)
  events.replaceChildren()
 }

 // 输入变更后使旧预览失效，包括仍在传输中的结果。保存仅捕获本次已核验的不可变输入。
 async function run(){
  resetResult()
  const ticket=revision,input=draft.input
  if(!input.steps.length){
   result.innerHTML='<p class="panel pad">请添加动作后再核验。</p>'
   return
  }
  const button=get('[data-fu-run]')
  button.disabled=true
  result.innerHTML='<p class="panel pad">正在核验模拟动作…</p>'
  try{
   const report=await api('fulfillment/preview',input)
   if(!alive()||ticket!==revision)return
   result.innerHTML=assessment(report)
   events.innerHTML=eventTable(report,scene,catalog)
   enableSave(requestId=>api('fulfillment/save',{input,requestId}))
  }catch(error){
   if(alive()&&ticket===revision)result.innerHTML='<p class="warn">'+esc(error.message)+' 可点击「运行沙箱」重试。</p>'
  }finally{button.disabled=false}
 }

 function selectScene(next){
  scene=next
  draft=drafts.get(scene.id)||newDraft(scene.presets[0])
  get('[data-fu-rules]').innerHTML=rules(scene)
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.fuScene===scene.id))
  renderForm()
  return run()
 }
 function selectPreset(preset){
  draft=newDraft(preset)
  drafts.set(scene.id,draft)
  renderForm('[data-fu-preset]')
  return run()
 }
 function modify(fields,focus){
  draft={...draft,custom:true,input:{...draft.input,...fields}}
  drafts.set(scene.id,draft)
  resetResult()
  renderForm(focus)
  result.innerHTML=`<div class="panel fuPanel"><h2>${draft.input.steps.length?'等待重新核验':'请添加动作'}</h2>
   <p>输入已改变。运行沙箱后可核对每一步的回执、最终状态和告知。</p></div>`
 }

 for(const button of buttons)button.onclick=()=>selectScene(catalog.scenarios.find(s=>s.id===button.dataset.fuScene))
 get('[data-fu-job]').onchange=e=>{
  if(e.target.value)location.hash='validation/fulfillment/'+encodeURIComponent(e.target.value)
 }
 form.onchange=({target})=>{
  if(target.matches('[data-fu-preset]'))selectPreset(scene.presets.find(p=>p.id===target.value))
  if(target.matches('[data-fu-audio]'))modify({audio:target.value},'[data-fu-audio]')
  if(target.matches('[data-fu-adapter]'))modify({adapter:target.checked},'[data-fu-adapter]')
 }
 form.onclick=e=>{
  const button=e.target.closest('button')
  if(!button)return
  const d=button.dataset,steps=draft.input.steps.slice()
  if('fuRun' in d)return run()
  if('fuReset' in d)return selectPreset(draft.preset)
  const focus=i=>'[data-fu-edit="'+i+'"]'
  if('fuAdd' in d||'fuEdit' in d){
   const i=Number(d.fuEdit??steps.length)
   return editStep(scene,catalog,steps,i,change=>{
    if(!alive())return
    steps[i]=change
    modify({steps},focus(i))
   })
  }
  if('fuRemove' in d){
   const i=Number(d.fuRemove)
   steps.splice(i,1)
   return modify({steps},focus(Math.min(i,steps.length-1)))
  }
  const from=Number(d.fuUp??d.fuDown),to=from+('fuUp' in d?-1:1)
  modify({steps:moveStep(steps,from,to)},focus(to))
 }
 return selectScene(catalog.scenarios[0])
}

export async function fulfillment(id,section,rev){
 const host=main.querySelector('#validationBody')
 const alive=()=>app.revision===rev&&host.isConnected
 section.enableSave(null)
 const {saved}=section
 const [catalog,lab]=await Promise.all([
  api('fulfillment'),id&&!saved?api('fulfillment/lab/'+encodeURIComponent(id)):null
 ])
 if(!alive())return
 host.innerHTML='<div class="fuRoot"></div>'
 const root=host.firstElementChild
 root.onclick=e=>{
  const jump=e.target.closest('[data-fu-jump]')
  if(!jump)return
  const row=root.querySelector('[data-fu-step="'+jump.dataset.fuJump+'"]')
  row?.focus({preventScroll:true})
  row?.scrollIntoView({block:'center'})
 }
 if(saved||lab)return showSaved(root,catalog,saved?.result||lab,saved?.input)
 return sandbox(root,catalog,section.enableSave,alive)
}
