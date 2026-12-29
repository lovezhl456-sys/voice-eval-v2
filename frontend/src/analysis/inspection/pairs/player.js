import {esc,chip} from '../../../ui.js'
import {recording,bindMarks} from '../feedback/recording.js'
import {ms,option} from '../format.js'
import {button} from './queue.js'
import {confirmed} from './eligibility.js'

function pin(t,label,at,origin,kind=''){
 const has=Number.isFinite(at)
 const relative=has&&Number.isFinite(t.endMs)&&!t.uncertain?at-t.endMs:null
 const delay=relative==null?'':(relative>0?'+':'')+ms(relative)
 return `<button type="button" class="pr-pin ${kind}" ${has?'data-at="'+at+'"':'disabled'}>
 <small>${label}</small><b>${has?ms(at):'未定位'}</b><small>${has?origin:'可手动复听'}</small><span>${delay}</span></button>`
}
function points(c,t){
 const human=confirmed(c,t)?t.last.value:null
 const cue=t.cue||t.result?.cue
 const hint=t.judge&&!t.m?.guarded?'模型候选':'本机候选'
 const mark=(label,key)=>{
  const manual=human?.[key+'Ms']
  return pin(t,label,manual??cue?.[key]?.ms,manual==null?hint:'人工 v'+t.last.revision,'pr-focus')
 }
 return `<div class="pr-points">${pin(t,'用户末音',t.endMs,t.uncertain?'边界待核':'声学基准')}
  ${pin(t,'实际首声',t.voiceMs,'声学定位')}${mark('有效内容','useful')}${mark('关键结果','key')}
  ${pin(t,'助手末音',t.lastMs,'声学定位')}</div>
  <p class="pr-note">坐标从本通起点算。${t.uncertain||!Number.isFinite(t.endMs)?'用户末音待核，不计算相对延迟。':'末行相对本侧用户末音，正值表示较晚。'}点击复听前后各 2 秒。</p>`
}
function text(t){
 if(!t?.result)return '<p class="pr-note">没有本机定位结果。可直接听原音，手动记录位置或留待核对。</p>'
 const cue=t.result.cue
 return `<details class="pr-local"><summary>本机转写与候选 · 未经人工确认</summary>
  <p>用户　${esc(t.result.customer.text||'未识别')}</p><p>助手　${esc(t.result.assistant.text||'未识别')}</p>
  ${['useful','key'].map((k,i)=>cue?.[k]?`<p>${i?'关键结果':'有效内容'}候选　<button type="button" data-at="${cue[k].ms}">${ms(cue[k].ms)}</button> ${esc(cue[k].quote)}</p>`:'').join('')}</details>`
}
export function player(c,t){
 const lanes=[['mixed','合听'],['caller','只听用户'],['assistant','只听助手']].filter(([k])=>c.run?.[k])
 if(!lanes.length)return '<p class="pr-alert">本侧未取得可用音轨。请核对原投递，仍可切换另一侧。</p>'
 const {maxGapMs,gapAtMs}=c.quality?.assistant||{}
 const gap=t&&maxGapMs>=1000&&Number.isFinite(gapAtMs)&&gapAtMs>=t.start&&gapAtMs<t.stop
 const risk=t?.tailRisk||c.risks.has('tail')
 return `<div class="pr-audio"><label>${c.side} 侧声道<select id="pairLane">${lanes.map(([id,title])=>option(id,title,'mixed')).join('')}</select></label>
   <audio id="pairAudio" preload="metadata" controls aria-label="${c.side} 侧实际投递"></audio></div>
  <div class="pr-clips">${button('play:caller','用户原声')}${button('play:round','听整轮')}${button('play:context','重听前文')}${button('play:tail','听结尾')}${button('play:all','从头播放')}
  ${t?chip('本轮收音止于 '+ms(t.stop)):''}</div>
  <p class="pr-alert" data-audio-error role="alert" hidden>无法播放本声道，请切换声道或${button('play:retry','重新加载录音')}</p>
  ${t?points(c,t):''}
  ${gap?`<p class="pr-warn"><button type="button" data-at="${gapAtMs}">复听空白处</button> 间隔 ${ms(maxGapMs)}，请核对后续播出，不能据此认定漏播。</p>`:''}
  ${risk?'<p class="pr-warn">助手结尾需复听。收音上限或末音靠近边界，尚未确认截断。</p>':''}
  ${t&&t.voiceMs==null?'<p class="pr-warn">未定位到本轮助手新声，不能确认有效内容。</p>':''}
  ${text(t)}`
}
export function recordingKey(c,t){
 return JSON.stringify([c.k,c.run?.id,c.state?.stamp,t?.turn,t?.start,t?.stop])
}
export function connectPlayer(box,c,t,positions){
 const audio=box.querySelector('#pairAudio')
 if(!audio)return
 const lane=box.querySelector('#pairLane'),key=c.run.id+'-'+t?.turn
 const saved=positions.get(key)
 if(saved&&c.run[saved.lane])lane.value=saved.lane
 const fail=()=>{const error=box.querySelector('[data-audio-error]');if(error)error.hidden=false}
 const rec=recording(audio,lane,c.run,fail)
 const start=t?.start||0,stop=t?.stop||c.run.result?.durationMs||Infinity
 audio.onerror=fail
 audio.onloadedmetadata=audio.onplaying=()=>{
  const error=box.querySelector('[data-audio-error]')
  if(error)error.hidden=true
 }
 if(saved?.at||start)audio.currentTime=saved?.at??start/1000
 function bind(){
  bindMarks(box,audio,box.querySelector('#pairOpinion'))
  for(const el of box.querySelectorAll('[data-at]'))el.onclick=()=>{
   if(el.classList.contains('pr-focus')&&lane.value==='caller'&&c.run.assistant){
    lane.value='assistant';lane.onchange()
   }
   rec.around(Number(el.dataset.at),start,stop)
  }
 }
 bind()
 function play(kind){
  if(kind==='retry'){audio.load();return}
  if(kind==='caller'){
   if(!c.run.caller)return fail()
   if(lane.value!=='caller'){lane.value='caller';lane.onchange()}
  }
  if(kind==='context')rec.play(Math.max(0,start-6000),Math.min(stop,(t?.endMs??start)+1500))
  else if(kind==='tail')rec.play(Math.max(start,stop-4000),stop)
  else if(kind==='all')rec.play(0,Infinity)
  else rec.play(start,stop)
 }
 return {play,bind,key:recordingKey(c,t),close(){
  positions.set(key,{lane:lane.value,at:audio.currentTime})
  audio.onplaying=audio.onloadedmetadata=audio.onerror=null;rec.stop()
 }}
}
