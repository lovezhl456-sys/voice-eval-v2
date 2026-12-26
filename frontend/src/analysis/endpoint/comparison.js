import {options} from '../../ui.js'
import {ms} from './chart.js'
import {outcome} from './policies.js'
import {callLinks} from './results.js'
import {frameCount,frameView} from './frames.js'

function describe(hit){
 if(hit.trigger==='continue')return '续说前未触发'
 const time=ms(hit.at)
 if(hit.cut)return '误截 · '+time+(hit.trigger==='timeout'?'（超时）':'')
 return time+(hit.trigger==='timeout'?'（超时）':'（分数）')
}

function changeTags({w,a,b,linked}){
 const tags=[]
 if(w.kind==='pause'){
  if(a.cut&&!b.cut)tags.push('saved')
  if(!a.cut&&b.cut)tags.push('lost')
  if(b.trigger==='continue')tags.push('held')
  if(b.trigger==='timeout')tags.push('forced')
  return tags
 }
 if(b.at>a.at){
  tags.push('slow')
  if(linked.some(row=>row.kind==='end'))tags.push('direct')
 }
 if(b.at<a.at)tags.push('fast')
 if(b.trigger==='timeout')tags.push('timeout')
 return tags
}

const changes={all:'所有窗口',saved:'避免误截',lost:'新增误截',slow:'句末变慢',direct:'直接题变慢',fast:'句末变快',forced:'超时误截',timeout:'句末未触发',held:'等到续说'}

function line({w,linked},i,scores,slot){
 const n=frameCount(w,scores)
 const details=n?`<details class="epFrames" data-frame="${i}"><summary>查看 ${n} 个分数点</summary><div></div></details>`:
  scores?'<small>没有完整判停帧</small>':''
 const links=linked.map(r=>'<div>第 '+r.round+' 遍 '+callLinks(r,slot)+'</div>').join('')
 return `<tr><th>#${linked[0]?.number??'—'}</th><td>${w.kind==='pause'?'停顿 '+w.originMs+'–'+(w.originMs+w.durationMs):'句末 '+w.originMs}</td>
 <td></td><td><span></span>${details}</td><td></td>
 <td>${linked.length>1?'<details><summary>'+linked.length+' 个题次</summary>'+links+'</details>':links}</td></tr>`
}

// 只改变参数相关的三列。每行保留原通话和分数点的展开状态，关闭的图不生成 SVG。
export function comparison(host,windows,rows,scores,slot){
 const calls=new Map()
 for(const r of rows){
  if(!calls.has(r.sample))calls.set(r.sample,[])
  calls.get(r.sample).push(r)
 }
 const list=windows.map(w=>({w,linked:w.samples.flatMap(s=>calls.get(s)||[]).sort((a,b)=>a.number-b.number)}))
 host.innerHTML=`<div class="epBar"><label>对照点相对参考点<select data-diff>${options(changes,'all')}</select></label>
  <span class="small"></span></div>
  <div class="epTable epScroll"><table><thead><tr><th>题号</th><th>冻结窗口 · ms</th><th>参考点</th><th>对照点</th><th>变化</th><th>原通话</th></tr></thead><tbody>
  ${list.map((row,i)=>line(row,i,scores,slot)).join('')}</tbody></table><p hidden>没有符合本项条件的窗口。</p></div>`
 const filter=host.querySelector('select'),info=host.querySelector('.epBar span')
 const table=host.querySelector('table'),empty=host.querySelector('p')
 const trs=table.tBodies[0].rows
 let selected,reference
 for(const [i,item] of list.entries()){
  const row=trs[i],cells=row.cells
  Object.assign(item,{row,aCell:cells[2],bCell:cells[3].firstElementChild,tagCell:cells[4],details:cells[3].querySelector('details')})
 }
 function fill(item){
  const {details,w,b,linked}=item
  if(details?.open)details.lastElementChild.innerHTML=frameView(w,selected,scores,b,linked,slot)
 }
 table.addEventListener('toggle',e=>{
  if(e.target.matches('.epFrames'))fill(list[Number(e.target.dataset.frame)])
 },true)
 function draw(){
  let matched=0
  for(const item of list){
   const hidden=filter.value!=='all'&&!item.tags.includes(filter.value)
   if(item.row.hidden!==hidden)item.row.hidden=hidden
   if(!hidden)matched++
  }
  table.hidden=!matched;empty.hidden=!!matched
 }
 filter.onchange=draw
 return (before,after)=>{
  host.hidden=!after
  if(!after)return
  const aChanged=before!==reference,bChanged=after!==selected
  if(!aChanged&&!bChanged)return
  reference=before;selected=after
  const counts=Object.fromEntries(Object.keys(changes).map(k=>[k,0]))
  counts.all=list.length
  for(const item of list){
   if(aChanged){
    item.a=outcome(item.w,before,scores)
    item.aCell.textContent=describe(item.a)
   }
   if(bChanged){
    const b=outcome(item.w,after,scores)
    if(b.at!==item.b?.at||b.trigger!==item.b?.trigger)item.bCell.textContent=describe(b)
    item.b=b
    fill(item)
   }
   const tags=changeTags(item)
   for(const tag of tags)counts[tag]++
   const label=tags.filter(k=>k!=='slow'||!tags.includes('direct')).map(k=>changes[k]).join(' · ')||'—'
   if(label!==item.tagCell.textContent)item.tagCell.textContent=label
   item.tags=tags
  }
  for(const o of filter.options)o.textContent=changes[o.value]+' '+counts[o.value]
  info.textContent=['saved','lost','slow'].map(k=>changes[k]+' '+counts[k]).join('　')+' · 同音频同起点合并，查看原通话可展开各遍次。'
  draw()
 }
}
