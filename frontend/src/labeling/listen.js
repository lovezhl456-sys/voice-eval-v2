import {main,$,fail} from '../ui.js'
import {bindWave} from '../shared/sound.js'

let release=null
export function releaseListen(){release?.();release=null}

// 按采样位置播放，短词和判停点不依赖间隔不定的 timeupdate 事件。
export function connect(doc){
 releaseListen()
 const audio=main.querySelector('.playbar audio'),select=main.querySelector('.playbar select')
 audio.preload='metadata'
 const decoded=new Map()
 let context,source,token=0
 const stop=()=>{
  token++
  if(source){source.onended=null;source.stop();source.disconnect();source=null}
  if($('#clipStatus'))$('#clipStatus').textContent=''
 }
 release=()=>{stop();audio.pause();context?.close().catch(()=>{});decoded.clear()}
 audio.addEventListener('play',stop)
 select.addEventListener('change',stop)
 bindWave(main).catch(fail)
 async function seek(a,b,track=select.value){
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<=a||b>doc.durationMs)throw new Error('请先核对复听区间')
  stop();audio.pause()
  const ticket=token
  if(!context)context=new AudioContext()
  await context.resume()
  if(!decoded.has(track)){
   const buf=await fetch('./api/audio/'+encodeURIComponent(track))
   if(!buf.ok)throw new Error('无法读取标注录音')
   decoded.set(track,await context.decodeAudioData(await buf.arrayBuffer()))
  }
  if(ticket!==token)return
  const clip=decoded.get(track)
  if(a/1000>=clip.duration)throw new Error('选区超出当前声道')
  source=context.createBufferSource()
  source.buffer=clip;source.connect(context.destination)
  source.playbackRate.value=audio.playbackRate
  source.onended=()=>{if(ticket===token){source?.disconnect();source=null;if($('#clipStatus'))$('#clipStatus').textContent='播放结束'}}
  audio.currentTime=a/1000
  source.start(0,a/1000,(b-a)/1000)
  if($('#clipStatus'))$('#clipStatus').textContent=(track===doc.track?'客户':'对侧')+' '+a+'–'+b+' ms'
 }
 function focus(a,b){
  stop()
  for(const lane of main.querySelectorAll('.soundLane')){
   let mark=lane.querySelector('.labelSpan')
   if(!mark){mark=document.createElement('i');mark.className='labelSpan';lane.append(mark)}
   mark.style.setProperty('--from',Math.min(1,Math.max(0,a/doc.durationMs)))
   mark.style.setProperty('--width',Math.max(0,(Math.min(doc.durationMs,b)-Math.max(a,0))/doc.durationMs))
  }
 }
 return {audio,seek,focus,stop}
}
