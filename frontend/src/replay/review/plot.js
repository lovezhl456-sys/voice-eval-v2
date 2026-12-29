import {count} from '../ui.js'

// 每个动作是一个独立检查点。每帧等宽，帧中的动作按实际序号均分，不将横坐标解释为抵达时间。
export function plot(values,frames){
 const height=113,width=940,peak=Math.max(1,...values.map(v=>v.detail.summary.peak))
 const y=n=>height-98*n/peak
 const line=(steps,i)=>{
  let j=0,d='M0 '+height
  while(j<steps.length){
   let past=j+1
   while(past<steps.length&&steps[past].frame===steps[j].frame)past++
   for(let k=j;k<past;k++){
    const s=steps[k],x=width*(s.frame+(k-j)/(past-j))/frames
    d+='H'+x.toFixed(2)+'V'+y(s.balance.pending).toFixed(2)
   }
   j=past
  }
  const end=steps.length?Math.min(frames,steps.at(-1).frame+1):0
  return '<path class="mr-line mr-line-'+i+'" d="'+d+'H'+(end*width/frames).toFixed(2)+'"/>'
 }
 const grid=[1,.5,0].map(r=>'<line x1="0" x2="940" y1="'+y(peak*r)+'" y2="'+y(peak*r)+'"/>').join('')
 return `<div class="mr-graph">
 <span aria-hidden="true"><b>${count(peak)}</b><b>${count(Math.round(peak/2))}</b><b>0</b></span>
 <svg role="img" aria-label="逐事件待播曲线，峰值刻度 ${peak} 点" data-plot viewBox="0 0 ${width} 124" preserveAspectRatio="none">
  <g class="mr-grid">${grid}</g>${values.map((v,i)=>line(v.detail.steps,i)).join('')}
  <line class="mr-pointer" x1="0" y1="5" x2="0" y2="118"/></svg>
 <input type="range" data-seek aria-label="定位到媒体帧" min="0" max="${frames-1}" value="0">
 <div><span>帧 0</span><span>帧内按事件次序展开</span><span>帧 ${frames-1}</span></div></div>`
}
export function mark(root,frames,current){
 const marker=root.querySelector('.mr-pointer')
 const x=940*(current+.5)/frames
 marker.setAttribute('x1',x)
 marker.setAttribute('x2',x)
 const seek=root.querySelector('[data-seek]')
 seek.value=current
 seek.setAttribute('aria-valuetext','帧 '+current+'，'+current*20+' 毫秒')
}
