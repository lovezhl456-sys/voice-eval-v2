import {esc,chip,icon} from '../../ui.js'
import {download} from '../../shared/export.js'
import {difference,percent,filters,reason,exportRows} from './model.js'
import {segments,seconds} from './timeline.js'
import {bindPlayer} from './player.js'

const names={a:'A · 能量检测',b:'B · 周期检测'}
const changeLabels={LOST:'失检',GAINED:'新增检出',RECOVERED:'恢复'}
function summary(result){
 const {requested,groups,triggered,comparable,lossA,lossB,delta}=result
 const verdict=delta==null?'没有可比组':delta===0?'两路平均损失相同':delta<0?'B 损失较小':'A 损失较小'
 const meter=(name,value,tone)=>`<div class="ptMeter">
  <b>${name}</b><div aria-hidden="true"><i style="width:${Number.isFinite(value)?value:0}%;background:var(--${tone})"></i></div><strong>${percent(value)}</strong>
 </div>`
 return `<section class="panel ptSummary">
  <div><h3>共同帧损失率</h3>
   <strong>${comparable} <small>/ ${groups} 组可比</small></strong>
   <small>${requested} 段去重 · ${triggered} 组实际命中</small></div>
  <div>${meter(names.a,lossA,'sky')}${meter(names.b,lossB,'mint')}</div>
  <div><small>B 减 A · 百分点</small><strong>${difference(delta)}</strong><small>${verdict}</small></div>
 </section>
 <details class="ptMethod"><summary>两路本地声学检测 · 如何计算损失与新增检出</summary>
  <p>A 检测帧均方根振幅 ≥ 500。B 要求均方根振幅 ≥ 100，且去直流后 2–10 ms 时移内归一化自相关峰值 ≥ 0.60。两路收到同一份原声和同一份受扰音频。尾部不足 20 ms 的声音保留试听，不参与计算。</p>
  <p>同源组只检测首段，防止重复计数。每组用原声两路都检出的帧作分母，分别统计受扰后漏检的比例，再按可比来源组等权平均。未实际改变音频或无共同帧的组不计入平均值。新增检出可能来自噪声。这里不评价识别文字、模型能力或正式通话成绩。</p>
 </details>`
}

function matrixRow(row,index,title,current){
 const verdict=reason(row)
 const changed=row.a.lost+row.b.lost+row.a.gained+row.b.gained
 const tag=verdict?chip(verdict,'amber'):changed?'':chip('无变化')
 return `<tr class="${index===current?'ptChosen':''}">
   <td><button type="button" class="text" data-group="${index}" aria-pressed="${index===current}">${esc(title)}</button>
    <small>${row.demo?'合成':'原声'} · ${seconds(row.durationMs)} ${row.aliases.length?' · 合并 '+row.aliases.length+' 段':''}</small></td>
   <td>${row.hits.length} / ${row.selected}<small>共 ${row.frames} 帧</small></td>
   <td>${row.common}</td>
   <td>${percent(row.lossA)}</td><td>${percent(row.lossB)}</td>
   <td>${difference(row.delta)}${tag?'<small>'+tag+'</small>':''}</td>
  </tr>`
}

function matrix(rows,titles,filter,current){
 const visible=rows.flatMap((r,i)=>filters[filter][1](r)?[i]:[])
 const selected=visible.includes(current)?current:visible[0]
 const body=visible.map(i=>matrixRow(rows[i],i,titles[i],selected)).join('')
 const table=`<table><thead><tr><th>选择同源组</th><th>命中 / 抽中</th><th>共同帧</th>
  <th>A 损失</th><th>B 损失</th><th>差值</th></tr></thead><tbody>${body}</tbody></table>`
 const html=body?table:'<p class="ptQuiet">当前筛选没有匹配的来源组。</p>'
 return {html,selected}
}

function counts(row){
 const lines=['a','b'].map(key=>{
  const m=row[key]
  return `<tr><td>${key.toUpperCase()}</td><td>${m.clean} → ${m.altered}</td><td>${m.lost}</td><td>${m.gained}</td>
   <td>${m.episodes?m.recovered+' / '+m.episodes:'—'}</td></tr>`
 })
 return `<div class="ptCounts"><table><thead><tr><th>路</th><th>原声 → 受扰</th><th>失检</th><th>新增</th><th>恢复 / 失检段</th></tr></thead>
  <tbody>${lines.join('')}</tbody></table></div>
  <small>各路按自身检出帧计数。首次失检后，再次同时检出原声与受扰帧才计恢复。</small>
  <p>共同帧内，仅 B 保留 ${row.rescued} 帧，仅 A 保留 ${row.regressed} 帧。</p>
  <details data-changes><summary>核对帧变化和音频摘要</summary><div></div></details>`
}

function changes(row){
 const events=['a','b'].flatMap(key=>row[key].changes.map(event=>({...event,key})))
 events.sort((a,b)=>a.atMs-b.atMs)
 const buttons=events.map(e=>`<button type="button" class="text" data-at="${e.atMs}">${e.key.toUpperCase()} · ${changeLabels[e.type]} ${e.atMs} ms</button>`).join('')
 return `<div class="ptEvents">${buttons||'<small>两路均无帧变化</small>'}</div>
  <small>原声摘要　${esc(row.original)}<br>受扰摘要　${esc(row.changed)}</small>`
}

function evidence(host,row,name,load){
 host.innerHTML='<div data-listen></div>'+counts(row)
 const player=bindPlayer(host.querySelector('[data-listen]'),{
  name,duration:row.durationMs,intervals:segments(row.hits,20,row.durationMs),load:track=>load(row,track)
 })
 const details=host.querySelector('[data-changes]')
 details.ontoggle=()=>{
  if(!details.open)return
  details.ontoggle=null
  details.querySelector('div').innerHTML=changes(row)
  details.onclick=e=>{
   const target=e.target.closest('[data-at]')
   if(target)player.seek(Number(target.dataset.at))
  }
 }
 return player.release
}

export function showResult(host,{result,input,titles,load}){
 const rows=result.rows
 const options=Object.entries(filters).map(([key,[name,pick]])=>`<option value="${key}">${name} · ${rows.filter(pick).length}</option>`)
 host.innerHTML=summary(result)+`<div class="ptResultBody">
  <section class="panel ptMatrix">
   <div class="spread"><h3>同源损失矩阵</h3>
    <select data-filter aria-label="筛选来源组">${options.join('')}</select>
    <button type="button" data-export class="text">${icon('jobs')}脱敏导出</button>
   </div>
   <div data-list class="table-wrap"></div>
   <small>差值为 B 减 A，单位为百分点。只有音频实际改变才计为命中。噪声也会触发检测，损失较小不代表误检更少。</small>
  </section>
  <section class="panel ptEvidence" aria-label="选中来源的对听与变化"></section>
 </div>`
 const q=s=>host.querySelector(s)
 const filter=q('[data-filter]'),list=q('[data-list]'),detail=q('.ptEvidence')
 q('[data-export]').onclick=()=>download('同源干扰汇总',exportRows(input,result),true)
 let selected,release
 function select(i){
  release?.()
  selected=i
  if(i==null){
   detail.innerHTML='<p>换一个筛选条件后再试听。</p>'
   return
  }
  release=evidence(detail,rows[i],titles[i],load)
 }
 function render(){
  const data=matrix(rows,titles,filter.value,selected)
  list.innerHTML=data.html
  select(data.selected)
 }
 list.onclick=e=>{
  const b=e.target.closest('button[data-group]')
  if(!b||Number(b.dataset.group)===selected)return
  for(const current of list.querySelectorAll('[data-group]')){
   current.setAttribute('aria-pressed',current===b)
   current.closest('tr').classList.toggle('ptChosen',current===b)
  }
  select(Number(b.dataset.group))
 }
 filter.onchange=render
 render()
 return ()=>release?.()
}
