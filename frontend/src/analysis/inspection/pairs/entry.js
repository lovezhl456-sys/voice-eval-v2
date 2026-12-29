import {esc} from '../../../ui.js'
import {btn} from '../format.js'
import {reasons,reason,supports} from './eligibility.js'

export function summary(v,r,filters){
 if(!supports(r.metric))return ''
 const count=r.items.length,counts=new Map()
 for(const x of r.unfiltered){
  const k=reason(x.cell.item)
  counts.set(k,(counts.get(k)||0)+1)
 }
 const chip=(key,label,n)=>'<button type="button" data-ix="reason:'+key+'" aria-pressed="'+((filters.reason||'')===key)+'">'+label+' <b>'+n+'</b></button>'
 const group=Object.entries(reasons).filter(([k])=>counts.has(k)||filters.reason===k)
 const open=(key,label,kind)=>btn('pair:'+key,label,kind,'ear')
 return '<div class="pr-start"><div><strong>同题双侧复听</strong> <small>A 对 '+esc(v.candidate)+' · 当前筛选 '+count+' 题次，含全部页</small>'+
  '<div class="pr-reasons" role="group" aria-label="按原报告主要原因">'+chip('','全部',r.unfiltered.length)+
  group.map(([k,v])=>chip(k,v,counts.get(k)||0)).join('')+'</div></div>'+
  '<div class="buttons">'+(count&&!r.delta?open('list','查看缺口与人工覆盖','secondary')+open('start','连续核对','primary'):
    '<small>'+(r.delta?'请先核对发生变化的清单。':'当前没有匹配题次，清空筛选后可继续。')+'</small>')+'</div></div>'
}
