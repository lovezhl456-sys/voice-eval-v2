import {esc,icon,options} from '../../ui.js'
import {defaults,factors,inputFrom,selection} from './model.js'

export const permission='我有权在本机处理并试听所选录音'
const sourceName=s=>esc(s.title)+' · '+(s.durationMs/1000).toFixed(2)+' s'
function choices(sources,offset=0){
 return sources.map((s,i)=>`<label class="inline">
  <input type="checkbox" data-source="${i+offset}" ${s.demo?'checked':''}>
  <span>${sourceName(s)}</span>
 </label>`).join('')
}

function template(sources){
 const demo=sources.filter(s=>s.demo),user=sources.filter(s=>!s.demo)
 return `<div class="ptControls">
  <button type="button" data-sources aria-expanded="false" aria-controls="ptSamples">${icon('wave')}<span></span></button>
  <label>单一干扰<select name="kind">${options(factors,defaults.kind)}</select></label>
  <label>每帧概率 %<input name="rate" type="number" value="${defaults.rate}" required min="0" max="100"></label>
  <label data-noise>振幅上限<input name="level" type="number" value="${defaults.level}" required min="100" max="5000"></label>
  <label>随机种子<input name="seed" type="number" value="${defaults.seed}" required min="0" max="2147483647"></label>
  <button type="submit" class="primary">${icon('play')}本机试算</button>
 </div>
 <div class="ptNote"><span data-help></span><button type="button" class="text" data-default>恢复示例</button></div>
 <div id="ptSamples" hidden>
  <div class="spread"><h3>选择同源录音</h3><small>每段最长 30 秒 · 最多 8 段，去重后共 120 秒以内</small>
    <button type="button" data-clear class="text">清空已选</button></div>
  <small>合成信号 · 不含真人语音</small><div class="ptChoices">${choices(demo)}</div>
  <small>本地单轮录音与可核验的评测选区 · 已排除训练及留出材料</small>${user.length?`<div class="ptChoices">${choices(user,demo.length)}</div>`:'<p>未找到符合试算条件的录音。可使用上方合成信号。</p>'}
 </div>
 <label data-consent class="inline" hidden><input name="authorized" type="checkbox">${permission}</label>
 <p data-notice role="status" hidden></p>`
}

const hints={
 NOISE:'每个 20 ms 帧独立抽取，叠加均匀白噪声，振幅按 16 位采样值设置。',
 DROP:'每个 20 ms 帧独立抽取，命中的帧替换为等长静音，保留原时间坐标。',
 MULAW:'每个 20 ms 帧独立抽取，命中的帧经过 8 kHz PCMU 编码和解码。'
}

export function bindConditions(form,catalog,{invalidate,run}){
 const sources=[...catalog].sort((a,b)=>Number(b.demo)-Number(a.demo))
 form.innerHTML=template(sources)
 const q=s=>form.querySelector(s)
 const {kind,level,authorized}=form.elements
 const toggle=q('[data-sources]'),picker=q('#ptSamples'),notice=q('[data-notice]')
 const boxes=[...form.querySelectorAll('[data-source]')]
 const selected=()=>sources.filter((s,i)=>boxes[i].checked)
 function message(text,warning=false){
  notice.textContent=text
  notice.hidden=!text
  notice.classList.toggle('ptAlert',warning)
 }
 function update(){
  const chosen=selected()
  const {total,warning,needsConsent}=selection(chosen)
  toggle.querySelector('span').textContent=`原声 ${chosen.length} 段 · ${(total/1000).toFixed(1)} s`
  q('[data-consent]').hidden=!needsConsent
  authorized.required=needsConsent
  q('[data-noise]').hidden=level.disabled=kind.value!=='NOISE'
  q('[data-help]').textContent=hints[kind.value]
  q('[type=submit]').disabled=!!warning
  message(warning,!!warning)
 }
 function open(show){
  picker.hidden=!show
  toggle.setAttribute('aria-expanded',String(show))
 }
 function resetConsent(){
  authorized.checked=false
  invalidate()
  update()
 }
 toggle.onclick=()=>open(picker.hidden)
 picker.onkeydown=e=>{
  if(e.key==='Escape'){open(false);toggle.focus()}
 }
 q('[data-default]').onclick=()=>{
  form.reset()
  open(false)
  resetConsent()
  form.requestSubmit()
 }
 q('[data-clear]').onclick=()=>{
  for(const box of boxes)box.checked=false
  resetConsent()
 }
 form.oninput=e=>{
  if(e.target.hasAttribute('data-source'))return resetConsent()
  invalidate()
  update()
 }
 form.onsubmit=e=>{
  e.preventDefault()
  try{
   const input=inputFrom(form,selected())
   open(false)
   run(input)
  }catch(error){message(error.message,true)}
 }
 update()
 if(selected().length)form.requestSubmit()
 else open(true)
}
