import {main,fail} from '../ui.js'
import {bindWave,loadWave} from '../shared/sound.js'

let release=null
export function releaseListen(){release?.();release=null}

// 按采样位置播放，短词和判停点不依赖间隔不定的 timeupdate 事件。
export function connect(doc,root=main){
 releaseListen()
 const audio=root.querySelector('.playbar audio'),select=root.querySelector('.playbar select')
 audio.preload='metadata'
 const decoded=new Map(),lifetime=new AbortController()
 const lanes=Array.from(root.querySelectorAll('.soundLane'))
 const status=root.querySelector('#clipStatus')
 let context,source,token=0,frame=0,first=0,last=0,at=0,rate=1,selection=''
 const now=()=>source?Math.min(last,Math.round(first+(context.currentTime-at)*1000*rate)):Math.round(audio.currentTime*1000)
 function progress(){
  const ms=now()
  for(const lane of lanes)lane.style.setProperty('--progress',ms/doc.durationMs)
  if(source)frame=requestAnimationFrame(progress)
 }
 const stop=()=>{
  token++
  cancelAnimationFrame(frame)
  if(source){
   if(audio.paused)audio.currentTime=now()/1000
   source.onended=null;source.stop();source.disconnect();source=null
  }
  status.textContent=''
 }
 release=()=>{lifetime.abort();stop();audio.pause();context?.close().catch(()=>{});decoded.clear()}
 audio.addEventListener('play',stop)
 select.addEventListener('change',stop)
 // 波形和片段试听共用一次读取、一次解码。失败后手工重试会重新取原声。
 function load(track){
  if(!decoded.has(track))decoded.set(track,loadWave(track,lifetime.signal).catch(e=>{
   decoded.delete(track);throw e
  }))
  return decoded.get(track)
 }
 bindWave(root,load).catch(fail)
 async function seek(a,b,track=select.value){
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<=a||b>doc.durationMs)throw new Error('请先核对复听区间')
  stop();audio.pause()
  const ticket=token
  if(!context)context=new AudioContext()
  await context.resume()
  if(ticket!==token)return
  let clip
  try{clip=await load(track)}catch(e){if(ticket===token)throw new Error('无法读取标注录音，请重试');return}
  if(ticket!==token)return
  if(a/1000>=clip.duration)throw new Error('选区超出当前声道')
  source=context.createBufferSource()
  source.buffer=clip;source.connect(context.destination)
  first=a;last=b;rate=audio.playbackRate;at=context.currentTime
  source.playbackRate.value=rate
  source.onended=()=>{if(ticket===token){
   cancelAnimationFrame(frame);source.disconnect();source=null
   audio.currentTime=b/1000;status.textContent='播放结束'
  }}
  audio.currentTime=a/1000
  source.start(0,a/1000,(b-a)/1000)
  status.textContent=(track===doc.track?'客户':'对侧')+' '+a+'–'+b+' ms'
  progress()
 }
 function focus(a,b){
  const next=a+'-'+b
  if(next===selection)return
  selection=next;stop()
  for(const lane of lanes){
   let mark=lane.querySelector('.labelSpan')
   if(!mark){mark=document.createElement('i');mark.className='labelSpan';lane.append(mark)}
   mark.style.setProperty('--from',Math.min(1,Math.max(0,a/doc.durationMs)))
   mark.style.setProperty('--width',Math.max(0,(Math.min(doc.durationMs,b)-Math.max(a,0))/doc.durationMs))
  }
 }
 return {audio,seek,focus,stop,now,signal:lifetime.signal,customer:()=>load(doc.track)}
}
