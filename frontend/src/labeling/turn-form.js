import {esc,button,chip,link,options,busy,modal} from '../ui.js'
import {tails,ms} from './jobs.js'
import {reviewBy} from '../shared/label-rules.js'
import {waveform} from '../shared/sound.js'
import {connect} from './listen.js'
import {turnZoom} from './turn-zoom.js'

const kinds={ENDING:'句末',GAP:'停顿与续说',CUE:'插话表达',LATER:'再次发言',OVERLAP:'双方有声',ISOLATED:'短句或指令',UNCERTAIN:'需要判断',MULTIPLE:'多次发言',RECOVERED:'短录音补检',UNMARKED:'未标声音'}
const names={REPLY:'句末接话',WAIT:'等用户说完',STOP:'打断时停播',CONTINUE:'附和时续播'}
const hint=v=>v.cue==='STOP'?'可能要求停止或换题':'可能是在附和'
function explain(v){
 switch(v.kind){
  case 'CUE':return hint(v)+(v.overlap>0?'。两轨有重叠，先听双方再判断。':'。仅根据前后发言推测，请确认是否在播。')
  case 'GAP':
   if(v.originalUntil-v.originalEnd>=2300)return '间隔较长，可能是两次发言。核对上下文后再确认等待。'
   return v.action?'停顿后又有声音。听后文判断是否仍在说同一句话。':'这里可能只是在换气。请听完整句话，再选择等待或切到句末。'
  case 'MULTIPLE':return '前后有多次独立发言，需先排除第三人、转述或重复提问。'
  case 'RECOVERED':return '首次未检出，补检发现可能有声音。请听整条录音，确认是否为有效人声。'
  case 'UNMARKED':return '已有片段后还有一处短声。先核对是否是客户发言，再决定动作。噪声可跳过或改选其他位置。'
  case 'ENDING':return '句尾分数较高。请核对最后一个音节和有无后续补充。'
  case 'OVERLAP':return '有重叠声音。请切换音轨核对是否有播报、串音或其他人说话。'
  case 'LATER':return '长间隔后再次有声音，可能在追问或与他人说话。请听前后文。'
  case 'ISOLATED':return hint(v)+(v.overlap===0?'。两轨未检出重叠，先听双方确认。':'。缺少播报依据，需区分独立回答。')
  default:return '句末依据不足。可以手动选择动作，或跳过这份录音。'
 }
}
const clock=(key,label,max)=>`<label data-field="${key}">${label}<input name="${key}" type="number" step="1" min="0" max="${max}" required></label>`
export function reviewForm(host,d,{save,skip,active}){
 host.innerHTML=`<div class="guideHeader"><div><h2 tabindex="-1">${esc(d.title)}</h2>
  <span class="small">${esc(d.batch)} · v${d.version} · ${ms(d.durationMs)} · ${d.other?'双轨':'单轨'}</span></div>
  <div>${link('labels/'+d.id,'逐段标注','ear','text')}</div></div>
  <div class="labelAudio">${waveform([{name:'客户',id:d.track},{name:'对侧',id:d.other}])}
   <div class="guidePlay">
    ${button('hearContext','听前后文','play')+button('hearBefore','听到停顿')+button('hearSpan','只听片段')+button('stopClip','停止',null,'text')}
    <span id="clipStatus" role="status"></span></div></div>
  <div class="guidePoint">
   <div class="guideWhich"><select aria-label="选择核对位置" id="chooseMoment">${d.options.map((v,i)=>`<option value="${i}">${i+1} · ${kinds[v.kind]} · ${ms(v.startMs)}–${ms(v.endMs)}</option>`).join('')}</select>
    <span class="small">${d.total>200?'仅显示前 200 处，请到逐段标注查看其余位置':'共 '+d.total+' 处，选一处核准'}</span></div>
   <div id="guideText"></div>
   <div class="turnZoom"></div>
  </div>
  <form id="guideForm">
   <fieldset class="guideActions"><legend>助手应当</legend>${Object.entries(names).map(([k,text],i)=>`<label><input type="radio" name="move" value="${k}" required><span>${text}</span><kbd>${i+1}</kbd></label>`).join('')}</fieldset>
   <div class="guideInputs">
    ${clock('startMs','发言起点 · ms',d.durationMs)}${clock('endMs','发言终点 · ms',d.durationMs)}
    ${clock('untilMs','续说起点 · ms',d.durationMs)}
    <label>句尾<select name="tail"></select></label>
    <label>核对依据<select name="reviewBy">${options(reviewBy,'assisted')}</select></label>
   </div>
   <div class="guideEdges"><span class="small"></span>${button('toggleEdges','用预标时间',null,'text')}</div>
   <div class="guideSubmit"><span class="small" role="status" id="guideNotice">只确认本条时序，转写仍未审核。</span>
    ${button('skipMoment','跳过这份')}<button type="submit" class="primary" id="saveMoment">确认时序，下一份</button></div>
  </form>`
 const form=host.querySelector('form'),fields=form.elements,listen=connect(d)
 const pick=host.querySelector('#chooseMoment'),notice=host.querySelector('#guideNotice')
 const control=key=>host.querySelector('[data-act="'+key+'"]')
 const bind=(key,fn)=>{const b=control(key);b.onclick=()=>busy(b,fn)}
 const get=()=>d.options[+pick.value]
 const range=()=>[fields.startMs.valueAsNumber,fields.endMs.valueAsNumber,fields.untilMs.valueAsNumber]
 const zoom=turnZoom(host,form,listen,d.durationMs)
 function focus(){
  const [a,b,c]=range(),wait=fields.move.value==='WAIT'
  const x=wait?b:a,y=wait?c:b
  if(Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<y&&y<=d.durationMs)listen.focus(x,y)
  else listen.focus(0,0)
  const span=host.querySelector('.guideDelta')
  if(span)span.textContent=wait&&Number.isFinite(c)&&c>b?'等待 '+(c-b)+' ms':''
 }
 function move(){
  const action=fields.move.value
  const wait=action==='WAIT',v=get()
  fields.untilMs.disabled=!wait;fields.untilMs.closest('label').hidden=!wait
  if(wait&&fields.untilMs.value===''&&v.untilMs!=null)fields.untilMs.value=v.untilMs
  const states=action==='CONTINUE'?['none']:wait?['hold']:action==='STOP'?['complete','hold']:action?['complete']:['unknown']
  fields.tail.innerHTML=states.map(k=>`<option value="${k}">${tails[k]}</option>`).join('')
  fields.tail.disabled=states.length===1
  notice.textContent=action?(v.separate?'将新增一个时序片段，保留原转写。':'只确认时序，转写仍需另行审核。'):'尚无明确动作，请先复听再选择。'
  host.querySelector('#saveMoment').disabled=!action
  focus();zoom.select()
 }
 function edges(initial){
  const v=get()
  fields.startMs.value=initial?v.originalStart:v.startMs
  fields.endMs.value=initial?v.originalEnd:v.endMs
  fields.untilMs.value=(initial?v.originalUntil:v.untilMs)??''
  const changed=v.startMs!==v.originalStart||v.endMs!==v.originalEnd||v.untilMs!==v.originalUntil
  const b=control('toggleEdges')
  b.dataset.initial=initial?'yes':'no'
  b.hidden=!changed;b.textContent=initial?'用声音定位时间':'用预标时间'
  const origin=[v.originalStart,v.originalEnd,v.originalUntil].filter(x=>x!=null).join(' / ')
  host.querySelector('.guideEdges span').textContent=(v.kind==='UNMARKED'?'声音位置 ':'预标 ')+origin+' ms'+(changed&&!initial?' · 已按邻近原声定位，请复听确认':'')
  focus();zoom.select()
 }
 let initialValues,previous
 const values=()=>[fields.move.value,fields.tail.value,...range()].join('|')
 const changed=()=>initialValues!==values()
 function render(){
  const v=get(),gap=v.kind==='GAP'
  const badges=['<b class="guideDelta"></b>',v.score!=null?chip('句末 '+v.score.toFixed(2)):'',v.overlap!=null?chip('重叠 '+v.overlap+' ms'):chip('单轨无播报证据')].join('')
  const nearby=v.nearby?`<span class="guideNear">${gap?'续说':'前文'}　${esc(v.nearby)}</span>`:''
  host.querySelector('#guideText').innerHTML=`<div class="guideExplain">${chip(v.action?'机器提示':'需判断',v.action?'blue':'amber')}<span>${esc(explain(v))}</span>${badges}</div>
   <div class="guideExcerpt">${gap?'':nearby}<b>${esc(v.text||'未取得转写，请听原声')}</b>${gap?nearby:''}</div>`
  for(const x of fields.move)x.checked=x.value===v.action
  control('hearBefore').hidden=!gap
  edges(false);move()
  previous=pick.value;initialValues=values()
 }
 pick.onchange=()=>{
  if(changed()&&!window.confirm('未保存的修改将丢失。切换核对位置吗？')){pick.value=previous;return}
  listen.stop();render()
 }
 for(const x of fields.move)x.onchange=move
 for(const k of ['startMs','endMs','untilMs'])fields[k].oninput=focus
 bind('toggleEdges',()=>edges(control('toggleEdges').dataset.initial!=='yes'))
 bind('hearContext',()=>{
  const [a,b,c]=range(),v=get(),wide=['CUE','ISOLATED','LATER','MULTIPLE','UNMARKED'].includes(v.kind)
  const end=fields.move.value==='WAIT'&&Number.isFinite(c)?c:b
  return listen.seek(Math.max(0,a-(wide?11000:1350)),Math.min(d.durationMs,end+(v.kind==='GAP'?2200:1100)))
 })
 bind('hearBefore',()=>listen.seek(Math.max(0,range()[0]-1600),range()[1]))
 bind('hearSpan',()=>listen.seek(...range().slice(0,2)))
 bind('stopClip',()=>{listen.stop();listen.audio.pause()})
 bind('skipMoment',skip)
 host.querySelector('#saveMoment').onclick=e=>{if(e.detail>1)e.preventDefault()}
 form.onsubmit=async e=>{
  e.preventDefault()
  if(!active()||host.inert)return
  const [a,b,c]=range(),action=fields.move.value,wait=action==='WAIT'
  if(!action||a>=b||wait&&c<b+20){notice.textContent='请核对发言起止。等待需至少 20 ms。';return}
  const body={version:d.version,option:+pick.value,index:get().index,action,startMs:a,endMs:b,untilMs:wait?c:null,
   tail:fields.tail.value,reviewBy:fields.reviewBy.value,confirmed:true}
  try{await save(body)}catch(err){if(active())notice.textContent=err.message}
 }
 document.addEventListener('keydown',e=>{
  if(!active()||host.inert||modal.open||e.isComposing||e.repeat||e.defaultPrevented)return
  if(e.code==='Escape'){listen.stop();listen.audio.pause();return}
  if((e.metaKey||e.ctrlKey)&&e.code==='Enter'&&!e.altKey&&!e.shiftKey){e.preventDefault();host.querySelector('#saveMoment').click();return}
  if(!e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return
  const n=['Digit1','Digit2','Digit3','Digit4'].indexOf(e.code)
  if(n>=0){e.preventDefault();fields.move[n].click()}
  if(e.code==='KeyP'){e.preventDefault();control('hearContext').click()}
  if(e.code==='ArrowDown'){e.preventDefault();control('skipMoment').click()}
 },{signal:listen.signal})
 render()
 host.querySelector('h2').focus({preventScroll:true})
 return {signal:listen.signal,changed}
}
