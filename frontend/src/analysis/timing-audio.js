import {esc,icon,fail} from '../ui.js'
import {decision} from './timing-data.js'

export const seconds=n=>(n/1000).toFixed(3)+' 秒'
const percent=(n,total)=>Math.max(0,Math.min(100,n/total*100))
const row=(name,color)=>`<div class="tvLane"><span>${name}</span><canvas class="${color}" width="1080" height="92"></canvas></div>`

export function transport(v){
 const {take:t,check:c,detail:r}=v
 if(!c.waves)return ''
 const at=r?.focusMs??c.startMs
 const duration=t.result.durationMs
 const after=r?.resumeEndMs??c.endMs
 const mark=(a,b,color)=>`<i class="tvRegion ${color}" style="left:${percent(a,duration)}%;width:${percent(b-a,duration)}%"></i>`
 return `<div class="tvDeck">
  <div class="tvTrack" style="--cue:${percent(at,duration)}%;--cursor:${percent(at,duration)}%">
   ${row('客户','tvCaller')}${row('助手','tvBot')}
   <div class="tvOverlay">
    ${mark(c.startMs,c.endMs,'event')}${mark(c.endMs,after,'after')}
    <i class="tvCue"></i><i class="tvCursor"></i>
    <input type="range" min="0" max="${duration}" step="20" aria-label="双轨定位，左右方向键移动 20 毫秒" value="${at}">
   </div>
  </div>
  <div class="tvScale"><span>0</span><span>定位 <b data-now>${seconds(at)}</b></span><span>${seconds(duration)}</span></div>
  <div class="tvControls">
   <button type="button" data-snippet class="primary" aria-pressed="false">${icon('play')}听关键处</button>
   <select aria-label="复听声道" data-channel>
    ${[[t.mixed,'合听'],[t.caller,'客户'],[t.assistant,'助手']].filter(x=>x[0]).map(([id,n])=>`<option value="${esc(id)}">${n}</option>`).join('')}
   </select>
   <audio controls preload="metadata" aria-label="时序证据复听"></audio>
  </div>
  <div class="tvMarks">
   ${[[c.startMs,c.action==='WAIT'?'停顿开始':c.action==='REPLY'?'确认句末':'客户起声'],
     ...(c.action==='WAIT'?[[c.endMs,'等待结束']]:[]),
     ...(r?.resumeEndMs?[[r.resumeEndMs,'续说核对至']]:[]),
     ...(r?.replyAtMs!=null?[[r.replyAtMs,'接话首声']]:[]),
     ...(r?.focusMs>c.startMs?[[r.focusMs,decision(r.verdict)]]:[]),
     ...(r?.stopMs!=null&&c.action==='STOP'?[[c.startMs+r.stopMs,r.lowerBound?'观察截止':'旧回答末声']]:[]),
     ...(t.result.firstMs!=null&&c.action==='REPLY'?[[c.startMs+t.result.firstMs,'助手首声']]:[])]
     .map(([ms,name])=>`<button type="button" data-jump="${ms}">${name} ${seconds(ms)}</button>`).join('')}
  </div></div>`
}

export function attachTransport(root,v){
 const track=root.querySelector('.tvTrack')
 if(!track)return ()=>{}
 const {check:c,detail:r}=v
 const audio=root.querySelector('audio'),selector=root.querySelector('[data-channel]')
 const range=track.querySelector('input'),now=root.querySelector('[data-now]')
 const button=root.querySelector('[data-snippet]')
 const start=r?.focusMs??c.startMs
 let position=start,limit=null,frame=0,ticket=0,pending=null
 for(const [key,color] of [['customer','tvCaller'],['assistant','tvBot']]){
  const canvas=track.querySelector('.'+color),g=canvas.getContext('2d')
  g.fillStyle=getComputedStyle(canvas).color
  c.waves[key].forEach((p,i)=>{
   const h=Math.max(1,p*.9)
   g.fillRect(i*3,46-h/2,2,h)
  })
 }
 function cursor(n){
  position=Math.min(+range.max,Math.max(0,Math.round(n)))
  range.value=position
  range.setAttribute('aria-valuetext',seconds(position))
  track.style.setProperty('--cursor',percent(position,+range.max)+'%')
  now.textContent=seconds(position)
 }
 function tick(){
  if(pending!=null||audio.seeking){if(!audio.paused)frame=requestAnimationFrame(tick);return}
  cursor(audio.currentTime*1000)
  if(limit!=null&&position>=limit){limit=null;audio.pause();return}
  if(!audio.paused)frame=requestAnimationFrame(tick)
 }
 function sync(){
  const active=limit!=null&&!audio.paused
  button.setAttribute('aria-pressed',String(active))
  button.innerHTML=active?'停止关键处':icon('play')+'听关键处'
 }
 function seek(n,play=false,stopAt=null){
  limit=stopAt;cursor(n)
  pending=audio.readyState===0?position:null
  if(pending==null)audio.currentTime=position/1000
  const id=++ticket
  if(play)audio.play().catch(e=>{
   if(id===ticket&&audio.isConnected&&e.name!=='AbortError'){
    limit=null;sync();fail(new Error('无法播放该声道，请检查录音后重试'))
   }
  })
  sync()
 }
 function source(n,play){
  const rate=audio.playbackRate
  ticket++;audio.pause()
  audio.src='./api/audio/'+encodeURIComponent(selector.value)
  audio.onloadedmetadata=()=>{
   audio.playbackRate=rate
   if(pending!=null){audio.currentTime=pending/1000;pending=null}
  }
  seek(n,play)
 }
 range.oninput=()=>seek(+range.value)
 audio.onplay=()=>{sync();cancelAnimationFrame(frame);frame=requestAnimationFrame(tick)}
 audio.onpause=()=>{sync();cancelAnimationFrame(frame)}
 audio.onseeked=()=>{if(pending==null)cursor(audio.currentTime*1000)}
 audio.onended=()=>{limit=null;cursor(audio.currentTime*1000)}
 selector.onchange=()=>source(position,!audio.paused)
 button.onclick=()=>{
  if(!audio.paused&&limit!=null){limit=null;audio.pause();return}
  const left=Math.max(0,start-1300)
  const end=Math.min(+range.max,Math.max(start+2000,Math.min(start+4200,c.endMs+600)))
  seek(left,true,end)
 }
 for(const point of root.querySelectorAll('[data-jump]'))point.onclick=()=>seek(+point.dataset.jump,true)
 source(Math.max(0,start-700),false)
 return ()=>{ticket++;audio.onloadedmetadata=null;audio.pause();cancelAnimationFrame(frame);audio.removeAttribute('src');audio.load()}
}
