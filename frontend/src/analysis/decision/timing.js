import {esc,millis} from '../../ui.js'

const letter=(s,i)=>s.columns[i].slot||'ABCDE'[i]
const delta=n=>n==null?'—':(n>0?'+':'')+millis(n)
const title=(s,slice)=>slice.columns.map(i=>letter(s,i)).join(' / ')
const p95=(s,c)=>letter(s,c)+' '+millis(s.timing.all.series[c]?.p95)
export function timingView(s){
 const t=s.timing
 if(!t?.points.length)return '<p class="small">本范围没有可核对的首声话轮。</p>'
 return '<details class="dsTime"><summary>共同首声 P95　'+t.all.columns.map(c=>p95(s,c)).join('　')+
  '　·　纳入 '+t.all.count+' 轮，排除 '+t.all.excluded+' 轮</summary>'+
  '<div class="buttons"><label>统计范围 <select data-ds-slice>'+[t.all,...t.pairs].map((v,i)=>
   '<option value="'+i+'">'+(i?'两两':'全路')+' · '+title(s,v)+'</option>').join('')+'</select></label>'+
  '<label>按等待时长排序 <select data-ds-order></select></label></div><div data-ds-values></div></details>'
}
function cell(s,point,col){
 const item=s.columns[col].items[point.row],value=point.values[col],reason=point.reasons[col]
 const text=[value==null?'':millis(value),reason].filter(Boolean).join(' · ')
 return '<td>'+(item?.id&&item.audio?'<a href="#calls/'+esc(item.id)+'/'+point.turn+'">'+esc(text)+' ↗</a>':esc(text))+'</td>'
}
function render(s,slice,idx){
 const {points,withoutTiming}=s.timing
 const {columns,series,count,excluded,low,high,fraction}=slice
 const excludedIds=points.flatMap((p,i)=>columns.some(c=>p.reasons[c])?[i]:[])
 const numbers=series.map((v,i)=>'<tr><th>'+letter(s,columns[i])+'</th><td>'+millis(v.p50)+'</td><td>'+millis(v.p95)+
  '</td><td>'+delta(v.deltaP95)+'</td><td>'+delta(v.pairedDeltaP95)+'</td></tr>').join('')
 const table=(ids,sorted)=>'<div class="dsScroll"><table><thead><tr><th>升序</th><th>题目 · 遍次 · 话轮</th>'+
  columns.map(i=>'<th>'+letter(s,i)+'</th>').join('')+'</tr></thead><tbody>'+ids.map((id,index)=>{
   const point=points[id],r=s.rows[point.row]
   const rank=sorted?ids.length-index-1:-1
   const active=sorted&&(rank===low||rank===high)
   return '<tr'+(active?' class="dsKnot"':'')+'><td>'+(sorted?(rank+1)+(active?' · 插值':''):'排除')+
    '</td><td>'+esc(r.title)+' · 第 '+r.round+' 遍 · 第 '+point.turn+' 轮</td>'+columns.map(i=>cell(s,point,i)).join('')+'</tr>'
  }).join('')+'</tbody></table></div>'
 return '<p>同题、同遍、同话轮，所选版本全部完成且等待非负。共同 '+count+' 轮 · 排除 '+excluded+' 轮'+
 (withoutTiming?' · 另有 '+withoutTiming+' 个题次不计首声':'')+'。</p>'+
 (count?'<div class="dsScroll"><table><thead><tr><th>版本</th><th>P50</th><th>P95</th><th>P95 相对 A 的差值</th><th>逐轮减 A 后的 P95</th></tr></thead><tbody>'+numbers+'</tbody></table></div>'+
 '<p class="small">按 '+letter(s,columns[idx])+' 版从慢到快展示，序号为从快到慢的排名。P95 '+
 (low===high?'取第 '+(low+1)+' 项':'由第 '+(low+1)+'、'+(high+1)+' 项线性插值，后一项权重 '+fraction+'%')+'，可能没有恰好等于该值的通话。</p>'+
 table([...series[idx].order].reverse(),true):'<p>没有共同有效话轮，无法比较首声延迟。</p>')+
 (excluded?'<h4>排除明细 · '+excluded+' 轮</h4>'+table(excludedIds,false):'')
}
export function bindTiming(root,s){
 const box=root.querySelector('.dsTime')
 if(!box)return
 const slice=root.querySelector('[data-ds-slice]'),order=root.querySelector('[data-ds-order]')
 const scopes=[s.timing.all,...s.timing.pairs]
 const draw=()=>{root.querySelector('[data-ds-values]').innerHTML=render(s,scopes[slice.value],+order.value)}
 const change=()=>{
  order.innerHTML=scopes[slice.value].columns.map((k,i)=>'<option value="'+i+'">'+letter(s,k)+' 版</option>').join('')
  draw()
 }
 box.ontoggle=()=>{if(box.open&&!order.options.length)change()}
 slice.onchange=change
 order.onchange=draw
}
