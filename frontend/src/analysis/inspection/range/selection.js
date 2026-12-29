// 页码仅决定当前可见的行。导出和复测使用同一份按原顺序筛选的明细。
import {reasons,reason,supports} from '../pairs/eligibility.js'
export const pageSize=18
export const clear=()=>({state:'',q:'',group:'',side:'',page:1})
export const lane=ctx=>ctx.side==='b'&&ctx.view.job.paired?'b':'a'
export const slot=ctx=>lane(ctx)==='b'?ctx.view.candidate:'A'
export const pairName=v=>v.job.paired?'A 对 '+v.candidate:'A 版'

export function selection(v,m,key){
 if(key==='all')return {key,title:'全部原始记录',description:'按题次查看全部通话。没有新录音的记录保留原状态。',unit:'通',count:v.calls.length,total:v.calls.length,display:String(v.calls.length),entries:v.calls.map(cell=>({cell,state:'hit'}))}
 return Object.hasOwn(m,key)?m[key]:null
}
export function pick(metric,filters){
 const q=filters.q.trim().toLowerCase().replace(/^#/,'')
 const number=/^\d+$/.test(q)?Number(q):null
 return metric.entries.filter(({cell:c,state})=>{
  if(filters.state&&filters.state!==state||filters.group&&c.item.group!==filters.group||
    !metric.paired&&filters.side&&filters.side!==c.side)return false
  if(!q||number!==null)return !q||c.n===number
  if(c.item.row.title?.toLowerCase().includes(q))return true
  // 成对题次检索两侧证据，一次匹配只产生一个题次。
  return (metric.paired?c.item.cells:[c]).some(x=>x.run?.id?.toLowerCase().includes(q)||
   x.turns.some(t=>[t.result?.customer?.text,t.result?.assistant?.text].some(s=>s?.toLowerCase().includes(q))))
 })
}
export const uniqueSamples=items=>[...new Set(items.map(e=>e.cell.item.row.sample))]
export function rowKey({cell:c,turn},paired){
 const row=c.item.row
 return JSON.stringify([row.sample,row.round,paired?'pair':c.side,turn??null])
}
const revision=(cell,turn)=>[cell.run?.id,cell.run?.target,cell.run?.status,cell.reused,cell.official?.change,cell.input,cell.origin,cell.official?.reason,
 cell.state?.stamp,cell.v,cell.current?.id,cell.turns.filter(t=>!turn||t.turn===turn).map(t=>
  [t.turn,t.last?.revision,t.rule?.revision,t.judge?.id,t.judge?.judge])]
export function identity(ctx,metric,list){
 const v=ctx.view,p=v.job.plan
 return {
  version:JSON.stringify([v.job.id,v.candidate,p.signature,p.routeHash,p.rules,ctx.prior?.job.id,
   ctx.prior?.job.plan.signature,metric.retry?ctx.first?.job.id:null,slot(ctx),metric.key]),
  rows:list.map(e=>{
   const c=e.cell
   const columns=metric.paired?c.item.cells:[c]
   const before=e.before?(metric.retry?e.before.item.cells:[e.before]):[]
   const now=metric.retry?c.item.cells:columns
   return [rowKey(e,metric.paired),c.n,JSON.stringify([c.item.row.fingerprint,c.item.group,e.state,e.value,e.reason,
    ...before.map(x=>revision(x,e.turn)),...now.map(x=>revision(x,e.turn))])]
  })
 }
}
export function difference(previous,current){
 if(!previous)return null
 const before=previous.rows,after=current.rows
 if(previous.version===current.version&&before.length===after.length&&before.every((row,i)=>
  row[0]===after[i][0]&&row[1]===after[i][1]&&row[2]===after[i][2]))return null
 const a=new Map(before.map(row=>[row[0],row])),b=new Map(after.map(row=>[row[0],row]))
 const absent=(xs,d)=>xs.filter(row=>!d.has(row[0])).map(row=>row[1])
 const kept=after.filter(row=>a.has(row[0]))
 return {old:before.length,now:after.length,added:absent(after,a),removed:absent(before,b),
  changed:after.filter(([id,n,proof])=>a.has(id)&&a.get(id)[2]!==proof).map(row=>row[1]),
  order:before.filter(row=>b.has(row[0])).some(([id,n],i)=>b.get(id)[1]!==n||
   kept[i]?.[0]!==id),version:previous.version!==current.version}
}
export function resolve(ctx){
 const {view:v,filters:f}=ctx
 const metric=selection(v,ctx.m,ctx.metric)
 if(ctx.referenceNote&&ctx.base)return {error:ctx.referenceNote,rebase:true}
 if(!metric||ctx.invalid)return {error:ctx.invalid||'原指标不适用于当前版本，未放宽至其他指标。'}
 if(metric.paired&&f.side)return {error:'成对指标需要同时查看两侧，不能按单侧筛选。'}
 const sides=metric.lane?[metric.lane]:v.sides.map(a=>a[0].side)
 if(f.side&&!sides.includes(f.side))return {error:'所选版本不在当前指标范围内，请重新选择。'}
 if(f.group&&!v.rows.some(r=>r.group===f.group))return {error:'原题型已不可用。'+
  (ctx.expected?'原清单 '+ctx.expected.rows.length+' '+metric.unit+'，现无该题型。':'')+'请核对当前批次。'}
 if(f.reason&&(!supports(metric)||!Object.hasOwn(reasons,f.reason)))return {error:'原原因筛选不适用，请重新核对。'}
 const unfiltered=pick(metric,f)
 const items=f.reason?unfiltered.filter(e=>reason(e.cell.item)===f.reason):unfiltered
 const last=Math.max(1,Math.ceil(items.length/pageSize))
 if(f.page>last&&!ctx.expected)return {error:'原第 '+f.page+' 页已不可用，当前只有 '+last+' 页。请核对原筛选。',repage:true}
 const snapshot=identity(ctx,metric,items)
 const delta=difference(ctx.expected,snapshot)
 const page=Math.min(last,f.page)
 return {metric,items,unfiltered,sides,page,last,snapshot,delta,samples:uniqueSamples(items),rows:items.slice((page-1)*pageSize,page*pageSize)}
}
