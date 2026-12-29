import {esc,mediaAudio} from '../../ui.js'
import {btn,failure} from '../ui.js'

export function control(side,label){
 return `<div class="mr-player" data-channel="${side}">
  <strong>${esc(label)}</strong><select aria-label="${esc(label)}声道">
  <option value="assistant">助手轨</option><option value="caller">客户轨</option><option value="mixed">混合轨</option></select>
  ${btn('play:'+side,'听前后 1 秒')}${btn('range:'+side,'听选区','ghost')}
  <audio preload="none" aria-label="${esc(label)}原轨" controls></audio></div>`
}
// 仅在用户操作时加载，先撤销上一个地址。切投递、换声道或页面离开后，慢响应不能再启动播放。
export function players(ctx,values,move,remember=()=>{}){
 let token=0,request
 const groups=Array.from(ctx.body.querySelectorAll('[data-channel]'))
 function pause(){
  ++token;request?.abort()
  for(const el of groups)el.querySelector('audio').pause()
 }
 function release(el){
  const audio=el.querySelector('audio')
  audio.pause()
  if(el.dataset.url)URL.revokeObjectURL(el.dataset.url)
  delete el.dataset.url
  audio.removeAttribute('src')
  audio.load()
 }
 ctx.dispose(()=>{pause();groups.forEach(release)})
 for(const el of groups){
  el.querySelector('select').onchange=()=>{pause();release(el)}
  const audio=el.querySelector('audio')
  audio.onplay=()=>{
   for(const other of groups)if(other!==el)other.querySelector('audio').pause()
  }
  audio.ontimeupdate=()=>{
   if(!ctx.live()||audio.paused)return
   if(audio.currentTime*1000>=+el.dataset.stop){audio.pause();return}
   move(Math.floor(audio.currentTime*50))
  }
  audio.onseeked=()=>{if(ctx.live()&&audio.paused&&audio.readyState>=1)move(Math.floor(audio.currentTime*50))}
  audio.onpause=()=>{if(ctx.live())remember()}
  audio.onended=()=>{delete el.dataset.stop}
 }
 async function play(side,from,until){
  pause()
  const run=values[side],el=groups.find(e=>+e.dataset.channel===side)
  if(!el||!run.entry.hasTrack)throw Error('该投递没有保存的合成音轨')
  const audio=el.querySelector('audio')
  const channel=el.querySelector('select').value
  const current=token
  request=new AbortController()
  try{
   if(!el.dataset.url){
    const blob=await mediaAudio(run.entry.id,channel,request.signal)
    if(!ctx.live()||token!==current)return
    el.dataset.url=URL.createObjectURL(blob)
    audio.src=el.dataset.url
   }
   const stop=Math.min(until,run.entry.summary.frames*20)
   if(stop<=from)throw Error('所选范围超出该侧的已录区间')
   el.dataset.stop=stop
   audio.currentTime=from/1000
   await audio.play()
   if(token!==current||!ctx.live())audio.pause()
  }catch(error){
   if(token===current&&ctx.live()&&error.name!=='AbortError')failure(ctx,error)
  }
 }
 return {pause,play}
}
