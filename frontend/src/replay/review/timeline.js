import {btn,head,num} from '../ui.js'
import {plot,mark} from './plot.js'
import {checkpoint,eventTable} from './evidence.js'
import {control,players} from './listen.js'
import {exportRange} from './difference.js'

function groupSteps(steps){
 const byFrame=new Map()
 for(const row of steps){
  if(!byFrame.has(row.frame))byFrame.set(row.frame,[])
  byFrame.get(row.frame).push(row)
 }
 return byFrame
}
function position(steps,frame){
 let a=0,b=steps.length
 while(a<b){
  const mid=(a+b)>>1
  if(steps[mid].frame<=frame)a=mid+1
  else b=mid
 }
 return a
}
export function timeline(ctx,values,diff){
 const root=ctx.body.querySelector('[data-timeline]')
 const steps=values.map(v=>v.detail.steps)
 const byFrame=steps.map(groupSteps)
 const frames=Math.max(1,...steps.map(s=>(s.at(-1)?.frame??0)+1))
 const size=values.length-1
 const left=size?values[0].entry.id:null
 const labels=size?['参考侧','当前侧']:['当前投递']
 const controls=btn('reset','复位')+btn('prevFrame','上一帧')+btn('prev','上一步')+btn('auto','连续推进','primary')+
   btn('next','下一步')+btn('nextFrame','下一帧')
 root.innerHTML=`<section class="panel mr-stage">
  ${head('逐帧队列 · 样点','曲线按事件展开。点击或使用方向键选帧，逐步核对同一帧内的取出、撤销和写入。',
    labels.map((l,i)=>'<b class="mr-key mr-key-'+i+'">'+l+'</b>').join(''))}
  ${plot(values,frames)}
  <div class="mr-controls"><div class="buttons">${controls}</div>
   <div class="mr-filters">${num('跳至帧','jump',0,frames-1)}${btn('jump','定位')}
   ${diff?'<label class="mr-flag"><input type="checkbox" data-only>只看差异帧</label>':''}</div></div>
  <div class="mr-mark" data-frame></div>
  <div data-steps class="mr-columns"></div>
  <div class="mr-players">${labels.map((l,i)=>control(i,l)).join('')}</div>
  <div class="mr-filters" data-range>${num('选区起始帧','from',0,frames-1)}${num('截止帧（含）','through',frames-1,frames-1)}
   ${btn('window','取当前帧前后 1 秒')}${btn('whole','全程')}${btn('json','下载脱敏诊断')}${btn('csv','下载差异表')}</div>
  <small>选区用于两侧试听和步骤导出。首差与总量始终标明全程口径。帧和绝对音频样点从 0 计数。</small>
 </section>`
 const q=s=>root.querySelector(s)
 const slider=q('[data-seek]'),jump=q('[name="jump"]'),from=q('[name="from"]'),through=q('[name="through"]')
 const label=q('[data-frame]'),panel=q('[data-steps]'),auto=q('[data-mr=auto]'),only=q('[data-only]')
 let frame=0,side=size,pointers=[],timer
 const player=players(ctx,values,n=>{if(n!==frame){stop();choose(n,[],true)}},remember)
 let lastSaved=0
 function remember(){
  if(!ctx.live())return
  lastSaved=performance.now()
  history.replaceState({...history.state,mediaPoint:{id:ctx.id,left,frame,side,pointers,from:from.value,through:through.value}},'')
 }
 window.addEventListener('pagehide',remember,{signal:ctx.signal})
 from.onchange=through.onchange=remember
 function stop(){clearInterval(timer);timer=null;auto.textContent='连续推进'}
 function render(playing=false){
  mark(root,frames,frame);jump.value=frame
  label.textContent='帧 '+frame+' · '+frame*20+' ms · 逐步操作跟随'+labels[side]+(diff?.frames.includes(frame)?' · 此帧有差异':'')
  panel.innerHTML=steps.map((list,i)=>{
   const p=pointers[i]
   return `<section data-side="${i}"><h3>${labels[i]}</h3>
    ${checkpoint(list[p-1],list[p])}${eventTable(byFrame[i].get(frame)||[],i,p)}</section>`
  }).join('')
  if(!playing||performance.now()-lastSaved>550)remember()
 }
 function choose(n,at=[],playing=false){
  frame=Math.max(0,Math.min(frames-1,n))
  pointers=steps.map((s,i)=>at[i]??position(s,frame))
  render(playing)
 }
 function move(d,byFrames=false){
  let n=frame+d
  const current=pointers[side],list=steps[side]
  if(!byFrames){
   const p=current+d
   if(p<0||p>list.length){stop();return}
   const row=list[p-1]
   n=row?.frame??0
   if(!only?.checked||diff.frames.includes(n)){
    if(!p)choose(0,steps.map(()=>0))
    else focusPoint(side,p)
    return
   }
  }
  if(only?.checked){
   const available=diff.frames.filter(f=>f>=0&&f<frames)
   n=d>0?available.find(f=>f>=n):available.findLast(f=>f<=n)
  }
  if(n==null||n<0||n>=frames){stop();return}
  choose(n)
 }
 function focusPoint(i,p){
  const row=steps[i]?.[p-1]
  if(!row)return
  side=i
  const order=byFrame[i].get(row.frame).findIndex(x=>x.seq===p)
  choose(row.frame,byFrame.map(map=>{
   const group=map.get(row.frame)
   return group?.[Math.min(order,group.length-1)]?.seq
  }))
 }
 function selectFrame(n){
  if(!Number.isInteger(n))return
  stop();player.pause();choose(n)
 }
 function filter(){
  if(!only.checked)return
  if(!diff.frames.length){only.checked=false;label.textContent='当前两个过程没有差异帧';return}
  selectFrame(diff.frames.find(n=>n>=frame)??diff.frames[0])
 }
 if(only)only.onchange=filter
 slider.oninput=()=>selectFrame(+slider.value)
 q('[data-plot]').onclick=e=>{
  const bounds=e.currentTarget.getBoundingClientRect()
  selectFrame(Math.floor((e.clientX-bounds.left)/bounds.width*frames))
 }
 jump.onkeydown=e=>{if(e.key==='Enter'&&jump.reportValidity())selectFrame(+jump.value)}
 ctx.dispose(stop)
 const restored=history.state?.mediaPoint
 if(restored?.id===ctx.id&&restored.left===left&&restored.pointers?.length===steps.length){
  if(restored.from!=null){from.value=restored.from;through.value=restored.through}
  side=restored.side;choose(restored.frame,restored.pointers)
 }else choose(Number(ctx.params.get('frame'))||0)
 return async action=>{
  const [op,name,pos]=action.split(':')
  const active=!!timer
  stop();player.pause()
  if(op==='auto'){
   if(active)return
   if(pointers[side]===steps[side].length)choose(0,steps.map(()=>0))
   auto.textContent='暂停'
   timer=setInterval(()=>move(1),160);return
  }
  if(op==='reset'){if(only)only.checked=false;choose(0,steps.map(()=>0))}
  if(op==='point')focusPoint(+name,+pos)
  if(op==='jump'&&jump.reportValidity())selectFrame(+jump.value)
  if(op==='prev'||op==='next')move(op==='prev'?-1:1)
  if(op==='prevFrame'||op==='nextFrame')move(op==='prevFrame'?-1:1,true)
  if(op==='delta'){
   const d=diff[name]
   choose(d.frame,[d.leftStep,d.rightStep].map((n,i)=>steps[i][n-1]?.frame===d.frame?n:null))
   root.scrollIntoView({block:'start'});slider.focus({preventScroll:true})
  }
  if(op==='window'||op==='whole'){
   from.value=op==='whole'?0:Math.max(0,frame-50)
   through.value=op==='whole'?frames-1:Math.min(frames-1,frame+49)
  }
  if(op==='play')return player.play(+name,Math.max(0,frame*20-1000),frame*20+1000)
  if(['range','json','csv'].includes(op)){
   if(!from.reportValidity()||!through.reportValidity())return
   if(+from.value>+through.value)throw Error('选区起始帧不能晚于截止帧')
   if(op==='range')return player.play(+name,+from.value*20,(+through.value+1)*20)
   await exportRange(ctx,left,+from.value,+through.value,op==='csv')
  }
 }
}
