import {button,esc,options,link,busy,modal} from '../../ui.js'
import {waveform} from '../../shared/sound.js'
import {connect} from '../listen.js'
import {ms,splits} from '../jobs.js'
import {reviewBy} from '../../shared/label-rules.js'
import {transcriptCard,textCandidates} from './card.js'

// 只提交本次核准的文字。时序、动作和审核来源由原片段及后端分用途校验保留。
export function loadText(d,version){
 if(d.version!==version)throw new Error('标注版本已变化，请重新选择录音')
 const candidates=textCandidates(d)
 return {...d,candidates,notice:candidates.length?'':'当前版本已没有需核对的转写分歧。请回查标注。'}
}
export function checkForm(host,d,{save,skip,active}){
 const pending=d.candidates
 host.innerHTML=`<div class="guideHeader"><div><h2 tabindex="-1">${esc(d.title)}</h2>
   <span class="small">v${d.version} · ${esc(splits[d.split]||d.split)} · ${ms(d.durationMs)} · 还需校对 ${pending.length} 段</span></div>
   <div id="seeProof"></div></div>
  <div class="labelAudio">${waveform([{name:'客户',id:d.track},{name:'对侧',id:d.other}])}
   <div class="guidePlay">${button('hearProof','听原片段','play')+button('hearWindow','听转写范围','ear')+button('proofContext','听前后文')+button('proofStop','停止',null,'text')}
    <span id="clipStatus" role="status"></span></div></div>
  <div class="guidePoint proofArea">
   <div class="guideWhich"><select aria-label="选择待核转写" id="proofItem">${pending.map((v,i)=>`<option value="${i}">片段 ${v.index+1} · ${ms(v.startMs)}–${ms(v.endMs)}</option>`).join('')}</select>
    <span id="proofBoundary" class="small"></span></div>
   <div id="proofPair"></div>
  </div>
  <form id="proofForm">
   <div class="proofToolbar">
    <label for="confirmedText">要确认的原话</label>
    ${button('proofMain','用主转写',null,'text')+button('proofOther','用对照文字',null,'text')}
    <label>核对依据<select name="reviewBy">${options(reviewBy,'assisted')}</select></label>
   </div>
   <textarea name="text" id="confirmedText" rows="2" maxlength="4000" required></textarea>
   <div class="guideSubmit"><span role="status" class="small" id="proofInfo"></span>
    ${button('skipProof',pending.length>1?'暂跳过本录音':'跳过这份')}<button type="submit" id="saveProof" class="primary">确认文字，下一段</button></div>
  </form>`
 const listen=connect(d),pick=host.querySelector('#proofItem'),form=host.querySelector('form')
 const fields=form.elements,info=host.querySelector('#proofInfo'),saveButton=host.querySelector('#saveProof')
 const ctl=k=>host.querySelector('[data-act="'+k+'"]')
 const bind=(k,fn)=>{const b=ctl(k);b.onclick=()=>busy(b,fn)}
 const selected=()=>pending[+pick.value]
 const update=()=>{
  const v=selected()
  const changed=fields.text.value!==v.text
  saveButton.disabled=!fields.text.value.trim()
  info.textContent=(changed&&v.words?.length?'更改文字会清空本段词时间。':'')+(d.split==='train'?'训练片段不能转题。':'范围沿用原片段，时序单独确认。')
 }
 let current=0
 function put(value){fields.text.value=value||'';update()}
 function render(){
  const v=selected(),from=v.textFromMs??v.startMs
  listen.stop();listen.audio.pause()
  current=+pick.value
  host.querySelector('#proofPair').innerHTML=transcriptCard(v)
  host.querySelector('#seeProof').innerHTML=link('labels/'+d.id+'/'+d.version+'~'+v.index,'逐段标注','ear','text')
  host.querySelector('#proofBoundary').textContent=from<v.startMs?'转写多听了前 '+(v.startMs-from)+' ms，漏字请到逐段标注修正边界。':'请以原片段内听到的文字为准'
  ctl('hearWindow').hidden=from===v.startMs
  ctl('proofMain').hidden=!v.text
  put(v.text)
  listen.focus(v.startMs,v.endMs)
 }
 pick.onchange=()=>{
  if(fields.text.value!==pending[current].text&&!window.confirm('未保存的转写修改将丢失。切换片段吗？')){pick.value=String(current);return}
  render()
 }
 fields.text.oninput=update
 bind('hearProof',()=>listen.seek(selected().startMs,selected().endMs,d.track))
 bind('hearWindow',()=>listen.seek(selected().textFromMs??selected().startMs,selected().endMs,d.track))
 bind('proofContext',()=>listen.seek(Math.max(0,selected().startMs-1250),Math.min(d.durationMs,selected().endMs+1250),d.track))
 bind('proofStop',()=>{listen.stop();listen.audio.pause()})
 function replace(value){
  const v=selected(),now=fields.text.value
  if(now&&now!==v.text&&now!==v.alternative&&!window.confirm('替换手工输入的文字吗？'))return
  put(value)
 }
 bind('proofMain',()=>replace(selected().text))
 bind('proofOther',()=>replace(selected().alternative))
 bind('skipProof',skip)
 saveButton.onclick=e=>{if(e.detail>1)e.preventDefault()}
 form.onsubmit=async e=>{
  e.preventDefault()
  if(!active()||host.inert||saveButton.disabled)return
  const v=selected(),text=fields.text.value
  if(!text.trim())return
  const item={startMs:v.startMs,endMs:v.endMs,intent:v.intent,tail:v.tail,notes:v.notes||'',status:'transcribed',text,
   words:text===v.text?v.words||[]:[]}
  const body={item,index:v.index,version:d.version,action:v.action||'',untilMs:v.action==='WAIT'?v.untilMs:null,reviewBy:fields.reviewBy.value}
  try{await save(body,pending.length>1)}catch(err){if(active())info.textContent=err.message}
 }
 document.addEventListener('keydown',e=>{
  if(!active()||modal.open||host.inert||e.isComposing||e.repeat||e.defaultPrevented)return
  if(e.code==='Escape'){listen.stop();listen.audio.pause();return}
  if((e.ctrlKey||e.metaKey)&&e.code==='Enter'&&!e.altKey&&!e.shiftKey){e.preventDefault();saveButton.click();return}
  if(!e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return
  const name={KeyP:'hearProof',Digit1:'proofMain',Digit2:'proofOther',ArrowDown:'skipProof'}[e.code]
  if(name&&!ctl(name).hidden){e.preventDefault();ctl(name).click()}
 },{signal:listen.signal})
 render()
 host.querySelector('h2').focus({preventScroll:true})
 return {signal:listen.signal,changed:()=>fields.text.value!==selected().text}
}
