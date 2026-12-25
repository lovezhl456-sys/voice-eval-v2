import {button,busy} from '../ui.js'

// 复用本页已解码的客户声道。滑动标尺时只移动定位线，放开后才更新放大窗口。
export function turnZoom(host,form,listen,duration){
 const box=host.querySelector('.turnZoom')
 const fields=form.elements
 box.innerHTML=`<div class="zoomBar">
  <label>定位<select aria-label="微调边界"><option value="startMs">发言起点</option><option value="endMs">发言终点</option><option value="untilMs">续说起点</option></select></label>
  <output></output>${button('zoomPlay','听交界','ear','text')}
  <span>拖动标线或用 ← → 微调 10 ms</span></div>
  <div class="zoomClip"><canvas width="1600" height="152" aria-hidden="true"></canvas>
   <input type="range" min="0" max="1" step="1" aria-label="边界位置，单位毫秒">
   <span class="zoomLeft"></span><span class="zoomRight"></span></div>`
 const canvas=box.querySelector('canvas'),g=canvas.getContext('2d')
 const handle=box.querySelector('input'),pick=box.querySelector('select'),time=box.querySelector('output')
 const play=box.querySelector('button')
 let buffer,dragging=false,left=0,right=duration
 const center=()=>fields[pick.value]?.valueAsNumber
 const valid=()=>Number.isInteger(center())&&center()>=0&&center()<=duration
 function marker(){
  const t=center()
  handle.disabled=play.disabled=!valid()
  if(handle.disabled){time.textContent='请核对时间';return}
  time.textContent=t+' ms'
  handle.value=String(t)
  handle.setAttribute('aria-valuetext',pick.selectedOptions[0].textContent+' '+t+' 毫秒')
  box.style.setProperty('--marker',(t-left)/(right-left))
 }
 function display(){
  if(!valid()){marker();return}
  const width=Math.min(2500,duration)
  left=Math.max(0,Math.min(duration-width,center()-Math.floor(width/2)))
  right=left+width
  handle.min=String(left);handle.max=String(right)
  box.querySelector('.zoomLeft').textContent=left+' ms'
  box.querySelector('.zoomRight').textContent=right+' ms'
  marker()
  if(!buffer||!canvas.isConnected)return
  const rate=buffer.sampleRate/1000,x=buffer.getChannelData(0),step=rate*width/canvas.width
  g.clearRect(0,0,canvas.width,canvas.height)
  g.fillStyle='#6087cb'
  for(let i=0;i<canvas.width;i+=2){
   let peak=0
   for(let k=Math.floor(left*rate+i*step);k<Math.min(x.length,Math.floor(left*rate+(i+2)*step));k++)peak=Math.max(peak,Math.abs(x[k]))
   const h=Math.max(1,Math.sqrt(peak)*72)
   g.fillRect(i,76-h,1.6,2*h)
  }
 }
 function select(key){
  const wait=fields.move.value==='WAIT'
  const end=wait||fields.move.value==='REPLY'
  pick.querySelector('[value="untilMs"]').disabled=!wait
  pick.value=key||((end||!fields.move.value)?'endMs':'startMs')
  display()
 }
 function move(t){
  if(!Number.isFinite(t))return
  const f=fields[pick.value]
  f.value=String(Math.min(duration,Math.max(0,t)))
  f.dispatchEvent(new Event('input',{bubbles:true}))
  marker()
 }
 for(const key of ['startMs','endMs','untilMs']){
  const f=fields[key]
  f.addEventListener('focus',()=>select(key))
  f.addEventListener('input',()=>{if(!dragging)select(key)})
 }
 pick.onchange=display
 play.onclick=()=>busy(play,()=>listen.seek(Math.max(0,center()-650),Math.min(duration,center()+650)))
 handle.oninput=()=>{dragging=true;move(handle.valueAsNumber)}
 handle.onchange=()=>{dragging=false;display()}
 handle.onblur=()=>{if(dragging){dragging=false;display()}}
 handle.onkeydown=e=>{
  if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.metaKey||e.ctrlKey)return
  e.preventDefault()
  move(center()+(e.shiftKey?50:10)*(['ArrowRight','ArrowUp'].includes(e.key)?1:-1))
 }
 listen.customer().then(v=>{buffer=v;if(box.isConnected)display()}).catch(()=>{
  if(!listen.signal.aborted)box.querySelector('.zoomBar>span').textContent='波形读取失败，可重试试听'
 })
 return {select}
}
