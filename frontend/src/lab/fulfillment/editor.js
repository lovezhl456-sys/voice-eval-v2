import {esc,icon,options,dialog,modal} from '../../ui.js'
import {actor,needsObject,usesTool,unusedKey,stepFrom} from './sequence.js'

function stepLine(step,i,size,scene,catalog){
 const n=i+1,who=actor(step.action)
 const subject=scene.objects[step.object]
 const action=scene.actions[step.action]
 const request=usesTool(step.action)?[step.key,'预设'+catalog.receipts[step.receipt]]:[]
 const context=[subject,...request].filter(Boolean).join(' · ')
 const control=(key,title,label,off=false)=>`<button type="button" data-fu-${key}="${i}" title="${title}" aria-label="第 ${n} 步，${title}" ${off?'disabled':''}>${label}</button>`
 return `<li class="fuStep">
  <span class="fuCount">${n}</span>
  <button class="fuEdit" type="button" title="编辑动作" data-fu-edit="${i}">
   <span class="fuActor" data-role="${who}">${who}</span>
   <span>${esc(action)}${context?'<small>'+esc(context)+'</small>':''}</span>
  </button>
  <div class="fuMove">${control('up','上移','↑',i===0)}${control('down','下移','↓',i===size-1)}${control('remove','移除',icon('close',14))}</div>
 </li>`
}

export function editor(draft,scene,catalog){
 const {input,preset}=draft
 const presets=Object.fromEntries(scene.presets.map(p=>[p.id,p.name]))
 const steps=input.steps.map((step,i,list)=>stepLine(step,i,list.length,scene,catalog)).join('')
 return `<div class="fuPanel panel">
  <div class="fuRow"><h2>模拟步骤</h2><button class="text" type="button" data-fu-reset>${icon('repeat',15)}还原预设</button></div>
  <label class="fuPreset">预设路径<select data-fu-preset>${options(presets,preset.id)}</select></label>
  <p>${draft.custom?'已自定义步骤或证据条件。可还原当前预设。':esc(preset.description)}</p>
  <div class="fuOptions">
   <label><input type="checkbox" data-fu-adapter ${input.adapter?'checked':''}>工具适配器</label>
   <label>录音<select data-fu-audio>${options(catalog.audioStates,input.audio)}</select></label>
  </div>
  <ol class="fuSteps" aria-label="依次执行的模拟动作">${steps}</ol>
  <div class="fuRow">
   <button type="button" data-fu-add ${input.steps.length>=64?'disabled':''}>${icon('add')}添加动作</button>
   <button class="primary" type="button" data-fu-run ${input.steps.length?'':'disabled'}>${icon('play',15)}运行沙箱</button>
  </div>
  <p class="fuNote">点击动作可编辑，最多 64 步。仅模拟本次操作，不会办理真实业务。</p>
 </div>`
}

export function editStep(scene,catalog,steps,index,onApply){
 const current=steps[index],action=current?.action||'SUBMIT'
 dialog(current?'编辑第 '+(index+1)+' 步':'添加一次动作',`<form class="fuForm">
  <label>动作<select name="action" autofocus>${options(scene.actions,action)}</select></label>
  <label data-for-object>模拟对象<select name="object">${options(scene.objects,current?.object||(scene.id==='CANCEL'?'TUE':'PLAN39'))}</select></label>
  <div data-for-tool>
   <label>沙箱请求号<input name="key" required pattern="[a-zA-Z0-9_\\-]{1,24}" maxlength="24" value="${esc(current?.key||unusedKey(steps))}"></label>
   <p>允许 1 至 24 个字母、数字、下划线或短横线。同号可检验重试，新号可检验重复办理。</p>
   <label>模拟工具返回<select name="receipt">${options(catalog.receipts,current?.receipt||'OK')}</select></label>
  </div>
  <div class="buttons end"><button class="primary">${current?'应用修改':'追加到末尾'}</button></div>
 </form>`)
 const form=modal.querySelector('.fuForm')
 const actionControl=form.elements.namedItem('action')
 function sync(){
  const tool=usesTool(actionControl.value)
  form.querySelector('[data-for-object]').hidden=!needsObject(actionControl.value)
  form.querySelector('[data-for-tool]').hidden=!tool
  form.elements.key.disabled=!tool
 }
 actionControl.onchange=sync
 sync()
 form.onsubmit=e=>{
  e.preventDefault()
  const change=stepFrom(Object.fromEntries(new FormData(form)))
  modal.close()
  onApply(change)
 }
}
