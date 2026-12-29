import {esc,rows} from '../../ui.js'
import {download} from '../../shared/export.js'
import {btn,digest,frame,get,head,notice,time} from '../ui.js'
import {counts,relations} from '../labels.js'

const types={input:'接收输入',operation:'操作次序',state:'逐步计量',write:'写轨后队列',pcm:'输出 PCM',result:'最终结果'}
const names={...counts,coverage:'覆盖范围',action:'事件',input:'输入',cause:'停止原因',endMs:'截止时间',firstMs:'首声',
 verdict:'原判',total:'总量',failure:'失败原因',snapshot:'结束状态',pcm:'样点'}
export function earliest(diff){
 return Object.keys(types).filter(k=>diff?.[k]).sort((a,b)=>diff[a].frame-diff[b].frame)[0]
}
export function deltaView(diff){
 if(!diff)return ''
 const first=earliest(diff)
 const why=diff.reasons.join('。')
 const label=diff.verdict==='MEASURED'?'实测差值':diff.verdict==='PASSED'?'一致':diff.verdict==='FAILED'?'出现退化':diff.verdict==='PARTIAL'?'仅对照可核字段':'条件改变'
 const lag=diff.lagDeltaMs==null?'':' · 最大送帧滞后变化 '+time(diff.lagDeltaMs)
 const cells=Object.entries(types).map(([k,title])=>{
  const d=diff[k]
  const hint=!d?(diff.verdict==='PARTIAL'?'已知范围未见差异':'相同'):
    (names[d.field]||d.field)+(d.sample==null?'':' #'+d.sample)
  return `<div>${d?btn('delta:'+k,title+' · 帧 '+d.frame,'text'):'<b>'+title+'</b>'}
    <small>${esc(hint)}</small>${d?'<span>'+esc(d.left)+' → '+esc(d.right)+'</span>':''}</div>`
 }).join('')
 return `<section class="panel mr-delta">${head(relations[diff.relation]+' · '+label,
  (!first?'未发现可验证的变化':types[first]+'最早变化在'+frame(diff[first].frame))+lag,
  first?btn('delta:'+first,'第一处差异','primary'):'')}
  ${why?notice(why,'warn'):''}<div class="mr-differences">${cells}</div></section>`
}
export async function exportRange(ctx,left,from,through,table){
 const query=new URLSearchParams({from,through})
 if(left)query.set('left',left)
 const value=await get('export/diagnosis/'+ctx.id+'?'+query)
 if(!ctx.live())return
 if(!table){download('媒体诊断-帧'+from+'至'+through,value);return}
 const data=[['局部列','版本','程序摘要','输入摘要','规则','模式','全程峰值','全程写入','全程清除','全程待播','停止','范围','步骤数','证据缺口']]
 for(const side of value.sides){
  const {summary:s}=side
  data.push([side.local,side.engine,side.build,side.input,side.rules,side.mode,s.peak,s.total?.written,s.total?.cleared,s.total?.pending,
   s.cause??'未知',from+'–'+through,side.steps.length,s.gaps.join('、')])
 }
 if(value.difference){
  const d=value.difference
  data.push([],['对比',relations[d.relation],d.verdict,d.reasons.join('、')],['全程首差','帧','局部列 1 步骤','局部列 2 步骤','绝对样点','字段','局部列 1','局部列 2'])
  for(const [key,name] of Object.entries(types)){
   const r=d[key]
   data.push(r?[name,r.frame,r.leftStep,r.rightStep,r.sample,names[r.field]||r.field,r.left,r.right]:[name,'未见差异'])
  }
 }
 data.push([],['局部列','帧','序号','动作','话轮','代次','源包序号','源样点','转换入队','累计入队','实写','清除','在途','待播','补零'])
 for(const side of value.sides)for(const s of side.steps)
  data.push([side.local,s.frame,s.seq,s.action,s.turn,s.generation,s.packet,s.sourceSamples,s.converted,
   s.balance.enqueued,s.balance.written,s.balance.cleared,s.balance.inFlight,s.balance.pending,s.padding])
 download('媒体差异-帧'+from+'至'+through,data,true)
}
