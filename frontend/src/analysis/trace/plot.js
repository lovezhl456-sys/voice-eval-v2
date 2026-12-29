import {playout} from '../playout/evidence.js'
import {esc,player} from '../../ui.js'
import {loadWave} from '../../shared/sound.js'
import {laneNames,lanePoints,sec} from './events.js'

const ratio=(ms,duration)=>100*ms/duration
const lanes=Object.keys(laneNames)
export function mediaView(call){
 const tracks=[['caller','客户'],['assistant','助手']].filter(([k])=>call[k])
 const sources=[['mixed','合听'],...tracks].filter(([k])=>call[k])
 return `<div class="traceControls"><b id="traceTime">0.000 s</b>
 ${sources.length?player(call[sources[0][0]],'时间轴同步复听'):'<small>无授权录音，仅能查阅事件。</small>'}
 <select id="traceChannel" aria-label="时间轴声道" ${sources.length?'':'disabled'}>${sources.map(([k,n])=>`<option value="${esc(call[k])}">${n}</option>`).join('')}</select>
 <select id="traceRate" aria-label="复听倍速">${[.75,1,1.25,1.5,2].map(n=>`<option value="${n}" ${n===1?'selected':''}>${n}×</option>`).join('')}</select>
 <select id="traceZoom" aria-label="放大时间轴"><option value="1">全通</option><option value="2">放大 2×</option><option value="4">放大 4×</option></select></div>
 <div class="traceAxis" id="traceAxis">
 <div class="traceLane"><span>录音时间</span><div class="traceTicks"></div></div>
 ${tracks.map(([k,n])=>`<div class="traceLane traceWave"><span>${n}</span><canvas data-track="${k}" width="1800" height="108" tabindex="0" aria-label="${n}录音，左右方向键定位"></canvas></div>`).join('')}
 ${lanes.map(k=>`<div class="traceLane"><span>${laneNames[k]}</span><div class="traceMarks" data-lane="${k}"></div></div>`).join('')}
 <div class="traceOverlay" aria-hidden="true"><div class="traceNeedle"></div></div>
 </div><div id="traceNotice" role="status" class="small"></div>`
}

function paint(canvas,data,start,end){
 const ctx=canvas.getContext('2d'),width=canvas.width
 ctx.clearRect(0,0,width,canvas.height)
 const samples=data.getChannelData(0),scale=data.sampleRate/1000
 ctx.fillStyle=canvas.dataset.track==='caller'?'#5489d7':'#20a384'
 for(let x=0;x<width;x+=3){
  const from=Math.floor((start+(end-start)*x/width)*scale)
  const to=Math.min(samples.length,Math.floor((start+(end-start)*(x+3)/width)*scale))
  let peak=0
  for(let i=from;i<to;i++)peak=Math.max(peak,Math.abs(samples[i]))
  const h=Math.max(1,Math.sqrt(peak)*53)
  ctx.fillRect(x,54-h,2,2*h)
 }
}

// 各声道按实际采样时间定位。放大只改变显示范围，播放速度和实际时钟独立。
export function bindPlot(root,call,events,choose,onTime){
 const axis=root.querySelector('#traceAxis'),note=root.querySelector('#traceNotice')
 const audio=root.querySelector('.traceControls audio'),rate=root.querySelector('#traceRate')
 const zoom=root.querySelector('#traceZoom'),channel=root.querySelector('#traceChannel')
 const time=root.querySelector('#traceTime'),buffers=new Map(),reader=new AbortController()
 let length=call.result?.durationMs||Math.max(1,...events.map(e=>e.ms||0)),left=0,right=length,at=0,selected=-1,frame=0
 const pins=new Map()
 const end=playout(call.result).endMs
 const cutoff=document.createElement('div')
 if(end!=null&&end<=length){
  cutoff.className='po-limit'
  root.querySelector('.traceOverlay').append(cutoff)
 }
 let lastPosition,lastLabel,lastTime
 const clamp=x=>Math.min(length,Math.max(0,x))
 const sync=()=>{
  const width=length/Number(zoom.value)
  left=Math.max(0,Math.min(length-width,at-width/2));right=left+width
  if(cutoff.isConnected){
   cutoff.hidden=end<left||end>right
   cutoff.style.right=(100-ratio(end-left,width))+'%'
  }
  axis.querySelector('.traceTicks').innerHTML=Array.from({length:6},(_,i)=>'<small>'+((left+width*i/5)/1000).toFixed(2)+'s</small>').join('')
  const visible=lanePoints(events,length).filter(e=>e.ms>=left&&e.ms<=right)
  pins.clear()
  for(const track of axis.querySelectorAll('[data-lane]')){
   const row=visible.filter(e=>e.lane===track.dataset.lane)
   const clusters=[]
   const laneWidth=track.clientWidth
   for(const event of row){
    const tail=clusters.at(-1)
    if(tail&&(event.ms-tail[0].ms)/width*laneWidth<20)tail.push(event)
    else clusters.push([event])
   }
   track.innerHTML=clusters.map(g=>{
    const e=g.find(x=>x.id===selected)||g[0]
    const names=g.map(x=>sec(x.ms)+' '+x.name).join(' / ')
    return `<button class="tracePin ${g.some(x=>['failed','cancelled','late'].includes(x.status))?'isWarn':''}" type="button"
      style="left:${ratio(g[0].ms-left,width)}%" data-point="${e.id}" data-members="${g.map(x=>x.id)}"
      aria-pressed="${selected===e.id}" title="${esc(names)}" aria-label="${esc(names)}">${g.length>1?g.length:''}</button>`
   }).join('')
   // 多条事件可以共用一个圆点。缩放或换区间时重建索引，播放时只查对应圆点。
   clusters.forEach((group,i)=>{
    const button=track.children[i]
    for(const event of group)pins.set(event.id,button)
   })
   track.parentNode.hidden=!events.some(e=>e.lane===track.dataset.lane&&Number.isFinite(e.ms)&&!e.supplement)
  }
  for(const [canvas,data] of buffers)paint(canvas,data,left,right)
 }
 function update(ms){
  at=clamp(ms)
  if(at<left||at>right)sync()
  const position=ratio(at-left,right-left)
  if(position!==lastPosition){
   axis.style.setProperty('--position',position+'%')
   lastPosition=position
  }
  if(at===lastTime)return
  lastTime=at
  const label=sec(at)
  if(label!==lastLabel){time.textContent=label;lastLabel=label}
  onTime(at)
 }
 function set(ms,play=false){
  if(!Number.isFinite(ms))return
  update(ms)
  if(!audio)return
  if(Number.isFinite(audio.duration)&&ms>audio.duration*1000+30){
   audio.pause();note.textContent='该时间超出了当前声道长度，请切换声道或核对收音。';return
  }
  audio.currentTime=at/1000
  if(play)audio.play().catch(e=>{if(e.name!=='AbortError')note.textContent='录音暂时无法播放，请检查声道和音频文件。'})
 }
 function tick(){
  if(!root.isConnected||!audio||audio.paused)return
  update(audio.currentTime*1000);frame=requestAnimationFrame(tick)
 }
 if(audio){
  audio.preload='metadata'
  audio.onplay=()=>{cancelAnimationFrame(frame);tick()}
  audio.onpause=()=>cancelAnimationFrame(frame)
  audio.ontimeupdate=()=>{if(audio.paused&&audio.readyState>=1)update(audio.currentTime*1000)}
  audio.onloadedmetadata=()=>{if(!call.result?.durationMs&&Number.isFinite(audio.duration)&&audio.duration>0){length=audio.duration*1000;sync();update(at)}}
  rate.onchange=()=>{audio.playbackRate=Number(rate.value)}
  channel.onchange=()=>{
   const resume=!audio.paused,position=at
   audio.pause()
   audio.src='./api/audio/'+encodeURIComponent(channel.value)
   audio.onloadedmetadata=()=>{audio.playbackRate=Number(rate.value);set(position,resume)}
  }
 }
 axis.onclick=e=>{
  const pin=e.target.closest('[data-point]')
  if(pin){
   const ids=pin.dataset.members.split(',').map(Number)
   choose(ids[(ids.indexOf(selected)+1)%ids.length],true)
   return
  }
  const band=e.target.closest('.traceMarks,canvas,.traceTicks')
  if(!band)return
  const box=band.getBoundingClientRect()
  set(clamp(left+(right-left)*(e.clientX-box.left)/box.width),true)
 }
 zoom.onchange=()=>{sync();update(at)}
 sync()
 for(const canvas of axis.querySelectorAll('canvas')){
  canvas.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key))return
   e.preventDefault();set(clamp(at+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?100:1000)),false)
  }
  // 先发起同题版本及文字请求，波形解码不占首批连接。
  queueMicrotask(async()=>{
   if(reader.signal.aborted)return
   try{
    const data=await loadWave(call[canvas.dataset.track],reader.signal)
    if(reader.signal.aborted||!root.isConnected)return
    buffers.set(canvas,data)
    paint(canvas,data,left,right)
   }catch{
    if(!reader.signal.aborted)note.textContent='部分声道无法绘制，事件仍可查阅。'
   }
  })
 }
 return {set,position:()=>Math.round(at),select(id){
  if(selected===id)return
  const previous=pins.get(selected),next=pins.get(id)
  selected=id
  if(previous===next)return
  previous?.setAttribute('aria-pressed','false')
  next?.setAttribute('aria-pressed','true')
 },destroy(){reader.abort();cancelAnimationFrame(frame);audio?.pause()}}
}
