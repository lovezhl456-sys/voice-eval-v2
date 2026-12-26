import {comparison} from './comparison.js'
import {esc,options} from '../../ui.js'
import {best,grid,front} from './policies.js'
import {mountPlot,ms,pct,policyName,wirePoints} from './chart.js'

function values(list,field){
 const unique=[...new Set(list.map(p=>p[field]))].sort((a,b)=>a-b)
 return Object.fromEntries(unique.map(k=>[k,String(k)]))
}

function card(label,p){
 return `<div><h3>${label}</h3><span>${policyName(p)}</span>
 <div class="epMetric"><b>${ms(p.wait)}</b> 平均检测等待　<b>${pct(p.rate)}</b> 误截</div>
 <small>误截 ${p.cuts} / ${p.pauses} 次，含超时误截 ${p.forced} 次<br>句末超时 ${p.timeouts} / ${p.ends} 次（${pct(100*p.timeouts/p.ends)}）</small></div>`
}

function initialPolicy(points,hasScores){
 const match=hasScores
  ? p=>p.threshold===.5&&p.min===100&&p.timeout===1500
  : p=>p.timeout===600
 return points.find(match)||points[0]
}

function panel(points,reference,scores,pauses,ends){
 const detectors=scores?`${esc(scores.detector)} · ${scores.step} ms 一帧 · 共同观测上限 ${scores.ceiling} ms`:'固定静音超时规则 · 没有分数触发，句末都按超时计'
 return `<p><strong>${detectors}</strong>　${pauses} 个停顿 · ${ends} 个句末 · 扫描 ${points.length} 组参数</p>
  <div class="epBar">
   <label>预算类型<select data-budget><option value="wait">平均等待上限（ms）</option><option value="rate">误截率上限（%）</option></select></label>
   <label>上限<input type="number" data-limit min="0" max="3000" step="any" value="600"></label>
   <button type="button" data-short>300 ms</button><button type="button" data-long>600 ms</button>
   <button type="button" data-select class="primary">按预算选点</button>
   <span class="small">预设仅供试算，未设为通过门槛。</span>
  </div>
  <div class="epBar">
   <label>超时（ms）<select data-time>${options(values(points,'timeout'),String(reference.timeout))}</select></label>
   <label>最短静音（ms）<select data-min ${scores?'':'disabled'}></select></label>
   <label>句末概率阈值<select data-threshold ${scores?'':'disabled'}>${scores?options(values(points,'threshold'),String(reference.threshold)):'<option>不适用</option>'}</select></label>
   <button type="button" data-pin>将对照点设为参考</button>
  </div>
  <p role="status" data-message></p>
  <div class="epSplit epCurve"><div class="epPlot" data-plot></div><div class="epCards"></div></div>
  <p class="small">每个点代表一组实际枚举的参数。${scores?'浅色为全部组合。':''}点击前沿点查看原题，连线仅辅助阅读。相同等待下优先低误截，误截相同时优先低等待，再比较超时次数。</p>
  <div data-comparison></div>`
}

// 预算和快捷选项只决定如何找对照点。固定参考点、手动选点共用下方更新逻辑。
function bindBudget(host,frontier,render){
 const budget=host.querySelector('[data-budget]')
 const limit=host.querySelector('[data-limit]')
 const short=host.querySelector('[data-short]')
 const long=host.querySelector('[data-long]')

 function choose(){
  const value=limit.valueAsNumber
  if(!limit.validity.valid||!Number.isFinite(value)){
   render(null,'请输入 0 到 '+limit.max+' 之间的有效预算。')
   return
  }
  const pick=best(frontier,budget.value,value)
  if(!pick){
   render(null,'在当前网格和样本下，预算不可达。请调整上限或检查样本范围。')
   return
  }
  const goal=budget.value==='wait'?'在等待预算内优先降低误截率。':'在误截预算内优先缩短等待。'
  render(pick,goal+' 可选前沿点 '+frontier.length+' 个。')
 }

 function setPreset(button,value,unit){
  button.textContent=value+unit
  button.onclick=()=>{
   limit.value=value
   choose()
  }
 }

 function setDimension(){
  const wait=budget.value==='wait'
  limit.max=wait?'3000':'100'
  limit.value=wait?600:10
  setPreset(short,wait?300:5,wait?' ms':'%')
  setPreset(long,wait?600:10,wait?' ms':'%')
  choose()
 }

 budget.onchange=setDimension
 limit.oninput=choose
 limit.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();choose()}
 }
 host.querySelector('[data-select]').onclick=choose
 setDimension()
}

export function simulator(host,windows,rows,scores,slot){
 const pauses=windows.filter(w=>w.kind==='pause').length
 const ends=windows.length-pauses
 if(!pauses||!ends){
  host.innerHTML=`<p class="epNotice">当前范围有 ${pauses} 个有效停顿、${ends} 个冻结句末。两类证据缺一不可，暂不生成曲线或预算结果。</p>`
  return
 }
 const points=grid(windows,scores)
 const frontier=front(points)
 let reference=initialPolicy(points,!!scores)
 let selected,lastReference,lastTimeout
 host.innerHTML=panel(points,reference,scores,pauses,ends)

 const q=selector=>host.querySelector(selector)
 const message=q('[data-message]'),plot=q('[data-plot]'),cards=q('.epCards')
 const timeout=q('[data-time]'),minimum=q('[data-min]'),threshold=q('[data-threshold]'),pin=q('[data-pin]')
 const move=mountPlot(plot,points,frontier)
 const compare=comparison(q('[data-comparison]'),windows,rows,scores,slot)

 // 超时缩短后，原先的最短静音可能不再可选。
 function setMinimum(wanted){
  if(!scores){
   minimum.innerHTML='<option>不适用</option>'
   return
  }
  if(lastTimeout===timeout.value){
   minimum.value=wanted
   return
  }
  lastTimeout=timeout.value
  const allowed=points.filter(p=>p.timeout===Number(timeout.value))
  minimum.innerHTML=options(values(allowed,'min'),String(wanted))
 }

 function render(next,note,focus=false){
  pin.disabled=!next
  message.textContent=note
  message.className=next?'small':'epNotice'
  if(next===selected&&reference===lastReference)return
  selected=next
  lastReference=reference
  if(next){
   timeout.value=next.timeout
   setMinimum(next.min)
   if(scores)threshold.value=next.threshold
  }
  move(reference,next)
  cards.innerHTML=card('参考点',reference)+(next?card('对照点',next):'<p>无可用对照点。</p>')
  compare(reference,next)
  if(focus)plot.querySelector('[data-point="'+points.indexOf(next)+'"]')?.focus({preventScroll:true})
 }

 function manual(){
  const point=points.find(p=>{
   if(p.timeout!==Number(timeout.value))return false
   return !scores||(p.min===Number(minimum.value)&&p.threshold===Number(threshold.value))
  })
  render(point,'手动选择的实际网格点，未按预算筛选。')
 }

 wirePoints(plot,(i,focus)=>render(points[i],'手动选择的前沿点，未按预算筛选。',focus))
 timeout.onchange=()=>{setMinimum(minimum.value);manual()}
 minimum.onchange=threshold.onchange=manual
 pin.onclick=()=>{
  reference=selected
  render(selected,'已固定参考点。调整预算或参数选择新的对照点。')
 }
 setMinimum(reference.min)
 bindBudget(host,frontier,render)
}
