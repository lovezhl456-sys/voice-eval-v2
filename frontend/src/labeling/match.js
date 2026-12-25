import {same} from '../shared/text-diff.js'

// 机器片段按起点排序，互不重叠。人工片段可能拆分、合并、后补或乱序。
const gap=(a,b)=>Math.max(0,b.startMs-a.endMs,a.startMs-b.endMs)

export function alignByTime(parts,item){
 if(!parts.length||!item)return {at:0,count:0,overlap:0}
 const a=Number(item.startMs),b=Number(item.endMs)
 if(!Number.isFinite(a)||!Number.isFinite(b)||a>=b)return {at:0,count:0,overlap:0}
 let low=0,high=parts.length
 while(low<high){
  const mid=(low+high)>>>1
  if(parts[mid].endMs<=a)low=mid+1
  else high=mid
 }
 let at=low,count=0,ratio=0,overlap=0
 for(let i=low;i<parts.length&&parts[i].startMs<b;i++){
  const p=parts[i],length=Math.min(b,p.endMs)-Math.max(a,p.startMs)
  if(length<=0)continue
  const weight=length/(Math.max(b,p.endMs)-Math.min(a,p.startMs))
  if(weight>ratio){at=i;overlap=length;ratio=weight}
  count++
 }
 if(!count&&(at===parts.length||at>0&&gap(item,parts[at-1])<=gap(item,parts[at])))at--
 return {at,count,overlap,first:low}
}

export function changes(parts,items){
 const covered=new Set()
 const matches=items.map(item=>{
  const best=alignByTime(parts,item),p=parts[best.at]
  const offset=best.count?Math.max(Math.abs(item.startMs-p.startMs),Math.abs(item.endMs-p.endMs)):null
  const text=!!best.count&&!same(item.text,p.text)
  for(let i=0;i<best.count;i++)covered.add(best.first+i)
  let type=!best.count?'missing':best.count>1?'complex':text?'text':offset>=100?'time':'close'
  return {...best,type,text,offset}
 })
 // 机器合并多个人工片段时单独提示，不将一条长转写误作每一小段的文字。
 const uses=new Map()
 for(const m of matches)if(m.count)uses.set(m.at,1+(uses.get(m.at)||0))
 for(const m of matches)if(m.count&&uses.get(m.at)>1)m.type='complex'
 return {matches,unpaired:parts.map((_,i)=>i).filter(i=>!covered.has(i))}
}
