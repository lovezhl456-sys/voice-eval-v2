import {esc,millis} from '../../ui.js'

// 横轴和纵轴使用各自的计量单位。没有人工内容证据时只呈现时序，不补齐内容得分。
export function timingScatter(scope){
 if(!scope?.comparable||!scope.timing?.all.count||scope.columns.length<2)return ''
 const all=scope.timing.all
 const points=scope.columns.map((c,i)=>({
  i,x:all.series[i].p95,y:c.timingJudged?100*c.timingPassed/c.timingJudged:null,
  name:'ABCDE'[i]+' · '+c.name,ratio:c.timingPassed+' / '+c.timingJudged
 })).filter(p=>p.x!=null&&p.y!=null)
 if(points.length<2)return ''
 const hi=Math.max(...points.map(p=>p.x),1)
 const ticks=[0,25,50,75,100]
 const grid=ticks.map(p=>{
  const x=70+6*p,y=180-1.5*p
  return '<path d="M70 '+y+'H670 M'+x+' 30V180"/><text x="61" y="'+(y+4)+'" text-anchor="end">'+p+'%</text>'+
   '<text x="'+x+'" y="202" text-anchor="middle">'+Math.round(hi*p/100)+'</text>'
 }).join('')
 const label=p=>p.name+' · 共同首声 P95 '+millis(p.x)+'（'+all.count+' 个话轮） · 时序达标 '+p.ratio+' 个可判题次'
 const dots=points.map(p=>{
  const x=70+600*p.x/hi,y=180-1.5*p.y
  return '<g class="dsDot" role="button" tabindex="0" data-ds-point="'+p.i+'" aria-label="'+esc(label(p))+
    '"><title>'+esc(label(p))+'</title><circle cx="'+x+'" cy="'+y+'" r="8"/><text x="'+x+'" y="'+(y+4)+'" text-anchor="middle">'+
    'ABCDE'[p.i]+'</text></g>'
 }).join('')
 return '<details class="dsPlot"><summary>时序达标率与共同首声 P95</summary>'+
  '<p class="small">纵轴按本版可判时序题次统计，横轴按全路共同话轮统计。未纳入正式回答复核，不代表内容质量。选择候选点或下方版本可筛选逐题列表。相同位置的点会重叠。</p>'+
  '<svg viewBox="0 0 728 237" role="group" aria-label="横轴首声 P95，纵轴时序达标率">'+
  '<g class="dsGrid">'+grid+'</g><text x="70" y="15">时序达标率</text><text x="370" y="230" text-anchor="middle">共同首声 P95（毫秒）</text>'+dots+'</svg>'+
  '<div class="buttons">'+points.map(p=>'<button data-ds-point="'+p.i+'" type="button">'+esc(label(p))+'</button>').join('')+'</div>'+
  '<p class="small">选择对照 A 可返回全部候选。没有有效时序数据的版本不绘制。</p></details>'
}

export function bindScatter(host,select){
 const plot=host.querySelector('.dsPlot')
 if(!plot)return
 function choose(event){
  const node=event.target.closest('[data-ds-point]')
  if(!node)return
  if(event.type==='keydown'){
   if(!['Enter',' '].includes(event.key)||node.tagName==='BUTTON')return
   event.preventDefault()
  }
  select(+node.dataset.dsPoint)
 }
 plot.addEventListener('click',choose)
 plot.addEventListener('keydown',choose)
}
