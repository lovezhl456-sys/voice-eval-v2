import {esc} from '../../ui.js'

export const fmt=value=>value==null?'—':Number(value.toFixed(1)).toLocaleString('zh-CN')
export const ms=value=>value==null?'—':fmt(value)+' ms'
export const pct=value=>value==null?'—':fmt(value)+'%'
export const policyName=p=>p.threshold==null?'固定 '+p.timeout+' ms':'阈值 '+p.threshold+' · 最短 '+p.min+' ms · 超时 '+p.timeout+' ms'

// 只连实际枚举出的有效前沿，各点使用原始值。不可达区域不插值。
function scales(plotted){
 const max=items=>Math.max(...items)
 const high=Math.max(200,Math.ceil(max(plotted.map(p=>p.wait))/200)*200)
 const ceiling=Math.max(20,Math.ceil(max(plotted.map(p=>p.rate))/20)*20)
 const x=p=>55+475*p.wait/high,y=p=>190-155*p.rate/ceiling
 return {x,y,high,ceiling}
}

function labeler({x,y}){
 // 实播的同率点常常贴近横轴，标记按纵向错开并用短线对回真实坐标。
 const occupied=[]
 return (p,label)=>{
  const left=x(p)>391
  const xx=x(p)+(left?-20:20)
  const edge=left?xx-100:xx
  const ys=Array.from({length:8},(_,i)=>35+i*20)
  const yy=ys.sort((a,b)=>Math.abs(a-y(p))-Math.abs(b-y(p))).find(v=>
    !occupied.some(box=>box.y===v&&Math.abs(edge-box.x)<108)&&
    (v>35||Math.abs(v-y(p))>10))??35
  occupied.push({x:edge,y:yy})
  return `<path d="M${x(p)} ${y(p)}L${xx} ${yy}" stroke="currentColor" opacity=".55"/>
   <text x="${xx}" text-anchor="${left?'end':'start'}" y="${yy+4}">${esc(label)}</text>`
 }
}

// 参数切换只移动参考和对照标记。全量散点、坐标及前沿保留原 DOM 和键盘焦点。
export function mountPlot(host,points,line){
 host.innerHTML=chart(points,['平均句末检测等待（ms）','句中误截率'],line)
 const axis=scales(points)
 const layer=host.querySelector('.epMarkers')
 return (reference,selected)=>{
  const label=labeler(axis)
  layer.innerHTML=[reference,selected].map((p,i)=>p?`<g class="epAnchor epColor${i}"><circle cx="${axis.x(p)}" cy="${axis.y(p)}" r="${i?11:8}"/>${label(p,i?'对照':'参考')}</g>`:'').join('')
 }
}

export function chart(points,axis,line=null){
 const plotted=points.filter(p=>p.wait!=null&&p.rate!=null)
 if(!plotted.length)return '<div class="epEmpty">缺少共同句末或有效分母，无法绘图。</div>'
 const {x,y,high,ceiling}=scales(plotted)
 const pointLabel=labeler({x,y})
 const sim=!!line,marks=line||plotted
 const grid=[0,.25,.5,.75,1].map(t=>`<path d="M55 ${190-155*t}H530 M${55+475*t} 35V190"/>
  <text text-anchor="end" x="47" y="${194-155*t}">${fmt(ceiling*t)}%</text>
  <text text-anchor="middle" x="${55+475*t}" y="209">${fmt(high*t)}</text>`).join('')
 const description=p=>p.label||policyName(p)
 return `<svg class="epChart" viewBox="0 0 570 240" role="group" aria-label="${axis.join('，')}">
  <text x="12" y="19">${axis[1]}</text><text x="292" y="232" text-anchor="middle">${axis[0]}</text>
  <g class="epLines">${grid}</g>
  ${sim?'<g class="epAll">'+plotted.map(p=>'<circle cx="'+x(p)+'" cy="'+y(p)+'" r="2"/>').join('')+'</g>':''}
  ${sim&&line.length>1?'<polyline class="epTrace" points="'+line.map(p=>x(p)+','+y(p)).join(' ')+'"/>':''}
  ${marks.map((p,i)=>`<g class="epDot epColor${p.side==='b'?1:0}" tabindex="0" role="button" data-point="${points.indexOf(p)}"
    aria-label="${esc(description(p))}，${ms(p.wait)}，${pct(p.rate)}"><title>${esc(description(p))}　${ms(p.wait)} / ${pct(p.rate)}</title>
    <circle cx="${x(p)}" cy="${y(p)}" r="${sim?5:6}"/>${sim?'':pointLabel(p,p.label)}</g>`).join('')}
  <g class="epMarkers"></g>
 </svg>`
}

export function wirePoints(host,select){
 host.onclick=e=>{
  const dot=e.target.closest('[data-point]')
  if(dot)select(Number(dot.dataset.point))
 }
 host.onkeydown=e=>{
  if(!['Enter',' '].includes(e.key)||!e.target.matches('[data-point]'))return
  e.preventDefault();select(Number(e.target.dataset.point),true)
 }
}
