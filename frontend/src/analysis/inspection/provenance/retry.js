import {firstComplete,related} from '../compare.js'
import {analyze,key} from '../data.js'

// 仅沿当前报告的父链回到首次齐全汇总。平行补跑和将来批次只在投递历史中展示。
export async function firstReport(v,readJob,catalog){
 const {history,job}=v
 const family=related(history.batches,job.id)
 if(family.length<2||history.truncated)return
 const chain=new Map(family.map(x=>[x.id,x])),earlier=[]
 let item=chain.get(job.id)
 while(item?.parent&&chain.has(item.parent)){
  chain.delete(item.id)
  item=chain.get(item.parent)
  if(item)earlier.push(item)
 }
 const first=firstComplete(history,job.id,earlier)
 if(!first)return
 const before=await readJob(first,v.candidate,true)
 if(before.plan.rules!==job.plan.rules||before.plan.routeHash!==job.plan.routeHash||before.mode!==job.mode||
    before.paired!==job.paired||before.rows.length!==job.rows.length||
    before.rows.some((r,i)=>key(r)!==key(job.rows[i])||r.a?.target!==job.rows[i].a?.target||r.b?.target!==job.rows[i].b?.target))
  throw Error('投递范围、题目顺序或实际版本不一致')
 return analyze(before,new Map(),catalog,history)
}
const changes={REGRESSED:'退步',FIXED:'修复',STABLE:'保持',BOTH:'仍需改进',UNKNOWN:'待核',NONE:'无结论'}
export function pairResult(c){
 const behavior=c.item.second?.official
 return '原判 '+(changes[c.item.row.change]||'未知')+' · 行为 '+(behavior?.change||'未知')+
    (behavior?.reason?'（'+behavior.reason+'）':'')
}
export const comparable=r=>!!r.behavior&&r.behavior!=='不可判'
