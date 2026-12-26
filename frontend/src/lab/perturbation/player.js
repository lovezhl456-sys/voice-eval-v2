import {esc,icon} from '../../ui.js'
import {marks,seconds} from './timeline.js'

function intervalTools(intervals,duration){
 if(!intervals.length)return '<p class="ptQuiet">未触发扰动，原声与受扰输入一致。</p>'
 return `<button type="button" class="ptRuler" aria-label="点击时间带定位，回车从首次命中处试听">
   ${marks(intervals,duration)}<i hidden></i>
  </button>
  <div class="ptAxis"><span>0 s</span><span>实际扰动 · ${intervals.length} 段</span><span>${seconds(duration)}</span></div>
  <div class="ptSeek"><button type="button" data-step="-1">上一段</button>
   <output></output><button type="button" data-step="1">下一段</button>
   <button type="button" data-seek class="text">从此处听</button>
  </div>`
}

// 只在请求试听时读取当前组的音频。切换样本或条件后，旧请求不得抢回播放位置。
export function bindPlayer(host,{name,duration,intervals,load}){
 host.innerHTML=`<div class="spread"><h3>同源对听 · ${esc(name)}</h3><small>两路检测共用输入</small></div>
  ${intervalTools(intervals,duration)}
  <div class="ptSwitch">
   <button type="button" data-track="clean" aria-pressed="false">${icon('play',14)}原声</button>
   <button type="button" data-track="changed" aria-pressed="false">${icon('play',14)}受扰后</button>
   <small role="status">切换保留听点与倍速</small>
  </div>
  <audio controls preload="none" aria-label="同源录音对听" hidden></audio>`
 const q=s=>host.querySelector(s)
 const audio=q('audio'),message=q('[role=status]'),ruler=q('.ptRuler')
 const urls=new Map()
 let selected=0,track='',revision=0,closed=false
 function showHit(position){
  if(!ruler)return
  const {start,end}=intervals[selected]
  q('output').textContent=`${selected+1} / ${intervals.length}　${start}–${end} ms`
  q('[data-step="-1"]').disabled=selected===0
  q('[data-step="1"]').disabled=selected===intervals.length-1
  const cursor=q('.ptRuler i')
  cursor.hidden=false
  cursor.style.left=100*(position??start)/duration+'%'
 }
 function playAt(at){
  audio.currentTime=Math.min(at,Number.isFinite(audio.duration)?audio.duration:at)
  audio.play().catch(e=>{
   if(!closed&&e.name!=='AbortError')message.textContent='请点击播放器继续试听'
  })
 }
 async function listen(next,position){
  const version=++revision
  const rate=audio.playbackRate
  audio.pause()
  if(!urls.has(next)){
   message.textContent='正在读取当前声道…'
   try{
    const blob=await load(next)
    if(version!==revision||closed)return
    urls.set(next,URL.createObjectURL(blob))
   }catch(e){
    if(version===revision&&!closed)message.textContent=e.message||'音频读取失败，请重试'
    return
   }
  }
  if(track!==next){
   audio.src=urls.get(next)
   audio.hidden=false
   audio.defaultPlaybackRate=rate
   audio.playbackRate=rate
   track=next
  }
  for(const b of host.querySelectorAll('[data-track]'))b.setAttribute('aria-pressed',b.dataset.track===track)
  message.textContent='切换保留听点与倍速'
  playAt(position)
 }
 audio.onerror=()=>{if(!closed)message.textContent='录音无法解码，请重新核对来源'}
 for(const button of host.querySelectorAll('[data-track]')){
  button.onclick=()=>listen(button.dataset.track,audio.ended?0:audio.currentTime)
 }
 if(ruler){
  const seek=()=>listen(track||'changed',Math.max(0,intervals[selected].start-250)/1000)
  q('[data-seek]').onclick=seek
  for(const b of host.querySelectorAll('[data-step]'))b.onclick=()=>{
   selected+=Number(b.dataset.step)
   showHit()
   seek()
  }
  ruler.onclick=event=>{
   const box=ruler.getBoundingClientRect()
   const at=event.detail===0?0:(event.clientX-box.left)*duration/box.width
   const distance=({start,end})=>Math.max(0,start-at,at-end)
   selected=intervals.reduce((best,item,i)=>distance(item)<distance(intervals[best])?i:best,0)
   const {start,end}=intervals[selected]
   // 连续干扰可能覆盖整段，不将带内的每次点击都跳回开头。
   const position=at>=start&&at<end?at:start
   showHit(position)
   listen(track||'changed',Math.max(0,position-250)/1000)
  }
  showHit()
 }
 function release(){
  closed=true
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  for(const url of urls.values())URL.revokeObjectURL(url)
 }
 return {release,seek:ms=>listen(track||'changed',Math.max(0,ms-250)/1000)}
}
