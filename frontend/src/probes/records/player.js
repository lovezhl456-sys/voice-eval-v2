import {label,btn,sec,sound} from '../common.js'
export const playable=t=>['READY','PARTIAL'].includes(t.state)&&t.samples>0
const names={'':'无实录',MIX:'合听',CALLER:'主叫',REMOTE:'对端',PLAN:'计划轨'}
const clock=seconds=>{
 const n=Math.round(seconds*1000)
 return String(Math.floor(n/60000)).padStart(2,'0')+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(n%1000).padStart(3,'0')
}
// 复听共用一只播放器。游标按媒体起点保存，绝不将计划轨自动替换成实发轨。
export function bindPlayer(ctx,host,detail,view,recheck){
 let {call,tracks,report}=detail
 let source,serial=0,disposed=false,using=null,raf
 tracks=tracks.filter(playable)
 const order=()=>['MIX','CALLER','REMOTE'].map(k=>tracks.find(t=>t.role===k)).filter(Boolean)
 let ordered=order()
 const available=()=>ordered.length?[...ordered.map(t=>t.role),'PLAN']:['','PLAN']
 const choices=()=>available().map(k=>'<option value="'+k+'" '+(role===k?'selected':'')+'>'+names[k]+'</option>').join('')
 // 缺少派生峰值时保留实录声道和听点，不把空画布当作静音。重建时只替换波形区。
 const laneKey=()=>ordered.map(t=>t.role+(t.peaks?.length?'':call.recording==='PENDING'?'…':'?')).join()
 function waveforms(){
  const pending=ordered.filter(t=>!t.peaks?.length).map(t=>names[t.role])
  const notice=pending.length&&call.recording!=='PENDING'?'<div class="p-note amber" role="status" data-wave-pending>'+
   pending.join('、')+'波形待重建。实录仍可回听，可点「核对原件并重建」恢复波形。</div>':''
  return notice+ordered.filter(t=>t.role!=='MIX'&&t.peaks?.length).map(t=>'<div class="p-wave"><b>'+names[t.role]+'</b>'+
   '<canvas width="1200" height="92" tabindex="0" role="slider" data-channel="'+t.role+'" aria-valuemin="0" aria-valuemax="'+range+'" aria-label="'+names[t.role]+'音轨，左右键定位"></canvas></div>').join('')
 }
 let position=Math.max(0,view.at||0),role=available().includes(view.channel)?view.channel:available()[0]
 let range=call.sent*20
 let gaps=report?.checks?.gaps||[]
 host.innerHTML='<div class="p-audio"><div class="spread">'+
 '<div class="buttons">'+btn('toggle','播放','primary','play')+'<output>'+clock(position/1000)+'</output></div>'+
 '<div class="buttons"><select aria-label="拨测声道">'+choices()+'</select>'+
 '<select aria-label="拨测倍速">'+[.75,1,1.25,1.5,2].map(n=>'<option value="'+n+'" '+(n===(view.rate||1)?'selected':'')+'>'+n+'×</option>').join('')+'</select></div></div>'+
 '<audio preload="metadata"></audio><div data-lanes>'+waveforms()+'</div>'+
 '<input type="range" aria-label="录音听点（毫秒）" min="0" step="1"><small data-range></small></div>'
 const audio=host.querySelector('audio'),seek=host.querySelector('input'),time=host.querySelector('output')
 const toggle=host.querySelector('[data-p=toggle]'),[channels,rate]=host.querySelectorAll('select')
 const status=host.querySelector('[data-range]')
 let lanes=Array.from(host.querySelectorAll('canvas'))
 const end=()=>role==='PLAN'?call.total*20:(tracks.find(t=>t.role===role)?.samples||0)/16
 const plot=(canvas)=>{
  const t=tracks.find(t=>t.role===canvas.dataset.channel),g=canvas.getContext('2d')
  const width=canvas.width,height=canvas.height
  g.clearRect(0,0,width,height)
  const x=frame=>frame/Math.max(call.sent,1)*width
  g.fillStyle=t.role==='CALLER'?'#31a68d':'#6199e7'
  const dx=x(t.samples/320)/Math.max(t.peaks.length,1)
  t.peaks.forEach((peak,i)=>{
   const h=Math.max(1,Math.sqrt(peak/32768)*(height-2))
   g.fillRect(i*dx,(height-h)/2,Math.max(1,dx*.75),h)
  })
  if(t.role==='REMOTE'){
   g.fillStyle='#c2823440'
   for(const gap of gaps)g.fillRect(x(gap.from),0,x(gap.until-gap.from),height)
  }
 }
 function draw(){
  view.at=position;view.channel=role;view.rate=+rate.value
  seek.max=end();seek.value=position
  time.textContent=clock(position/1000)
  for(const c of lanes){
   const ratio=Math.min(1,position/Math.max(range,1))
   c.parentElement.style.setProperty('--pos',String(ratio))
   c.setAttribute('aria-valuenow',String(Math.round(position)))
  }
 }
 function tick(){
  if(disposed||audio.paused||using!==role)return
  position=audio.currentTime*1000;draw();raf=requestAnimationFrame(tick)
 }
 const state=playing=>{toggle.textContent=playing?'暂停':'播放';toggle.setAttribute('aria-pressed',String(playing))}
 audio.onplay=()=>{state(true);cancelAnimationFrame(raf);raf=requestAnimationFrame(tick)}
 audio.onpause=()=>{cancelAnimationFrame(raf);state(false);if(!disposed&&using===role&&audio.paused&&audio.readyState){position=audio.currentTime*1000;draw()}}
 audio.onended=()=>{position=end();draw();state(false)}
 function bounds(){
  const tr=tracks.find(t=>t.role===role)
  seek.disabled=toggle.disabled=!role
  status.textContent=!role?(call.recording==='PENDING'?'实录准备中':'无可用实录，计划轨仅供对照'):role==='PLAN'?'仅供对照 · 锁定主叫，不能证明已经发出':'本机'+names[role]+' · '+label(tr?.state)+' · 0 至 '+sec(end())+
   (role!=='CALLER'&&gaps.length?(lanes.some(c=>c.dataset.channel==='REMOTE')?' · 阴影为未收到或无法还原的区间':' · 对端有未收到或无法还原的区间'):'')
  host.querySelector('[data-lanes]').hidden=!role||role==='PLAN'
 }
 function discard(){
  serial++;cancelAnimationFrame(raf)
  using=null
  audio.pause();audio.removeAttribute('src');audio.load()
  if(source)URL.revokeObjectURL(source)
  source=null
  state(false)
 }
 async function load(play){
  if(!role){discard();bounds();draw();return}
  const generation=++serial
  const wanted=role
  audio.pause();bounds();draw()
  if(using!==role){
   const file=role==='PLAN'?'flows/'+call.flowId+'/revisions/'+call.flowRevision+'/audio':'calls/'+call.id+'/tracks/'+role
   let blob
   try{blob=await sound(file,ctx.signal)}
   catch(e){
    if(disposed||generation!==serial||wanted!==role)return
    // 暂时无法读取时保留原选择，重试沿用同一轨。若服务端已经确认损坏则立即刷新本通。
    discard()
    if(wanted!=='PLAN'&&[404,409].includes(e.status))await recheck()
    throw e
   }
   if(disposed||!ctx.alive()||generation!==serial||role!==wanted)return
   if(source)URL.revokeObjectURL(source)
   source=URL.createObjectURL(blob);audio.src=source;using=role
  }
  audio.playbackRate=+rate.value;audio.currentTime=position/1000
  if(play)await audio.play().catch(e=>{if(e.name!=='AbortError')throw e})
 }
 function move(ms,play=false){
  position=Math.max(0,Math.min(ms,end()));draw()
  if(using===role&&!play){audio.currentTime=position/1000;return}
  return load(play)
 }
 const act=fn=>ctx.run(fn)
 channels.onchange=()=>act(async()=>{
  const next=channels.value,was=!audio.paused
  role=next
  if(position>end()){status.textContent='所选轨道未覆盖该听点，请先向前定位。';role=view.channel;channels.value=role;return}
  await load(was)
 })
 rate.onchange=()=>{audio.playbackRate=+rate.value;draw()}
 seek.oninput=()=>act(()=>move(+seek.value))
 toggle.onclick=e=>{
  e.stopPropagation()
  if(!audio.paused){position=audio.currentTime*1000;audio.pause();draw()}
  else act(()=>move(position>=end()?0:position,true))
 }
 function bindLanes(){
  for(const c of lanes){
  plot(c)
  c.onclick=e=>act(()=>move(range*e.offsetX/c.clientWidth,true))
  c.onkeydown=e=>{
   if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
   e.preventDefault()
   act(()=>move(e.key==='Home'?0:e.key==='End'?end():position+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?20:1000)))
  }
 }
 }
 bindLanes();draw();bounds()
 if(ordered.length)act(()=>load(false))
 return {
  update(next){
   const previous=laneKey()
   const before=tracks.find(t=>t.role===role)
   call=next.call;tracks=next.tracks.filter(playable);report=next.report
   range=call.sent*20;gaps=report?.checks?.gaps||[];ordered=order()
   const lost=role!=='PLAN'&&(!available().includes(role)||before?.digest!==tracks.find(t=>t.role===role)?.digest)
   if(lost){
    discard()
    role=ordered[0]?.role||''
    position=Math.min(position,end())
   }
   if(previous!==laneKey()){
    channels.innerHTML=choices()
    channels.value=role
    host.querySelector('[data-lanes]').innerHTML=waveforms()
    lanes=Array.from(host.querySelectorAll('canvas'))
    bindLanes()
   }else for(const c of lanes)plot(c)
   draw();bounds()
   if(lost&&role)act(()=>load(false))
  },
  playing:()=>!audio.paused,
  jump(at){
   if(!role||role==='PLAN'||end()<=at){role=ordered.find(t=>t.samples/16>at)?.role||role;channels.value=role}
   if(!role||at>=end()||role==='PLAN')throw Error('没有覆盖该听点的实录')
   return move(at,true)
  },
  release(){
   disposed=true;serial++;cancelAnimationFrame(raf)
   if(!audio.paused&&using===role){position=audio.currentTime*1000;draw()}
   discard()
  }
 }
}
