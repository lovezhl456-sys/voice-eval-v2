import {matchesRange} from '../validation.js'
import {amount} from '../scope.js'
import {completeReports} from '../../analysis/inspection/compare.js'

const equivalent=(a,b,keys)=>keys.every(key=>a[key]===b[key])
const holdoutFields=['grouped','groups','fresh','seen','overlap','unknownSpeakers']
export function samePreview(input,facts,p){
 if(!matchesRange(input,p)||!equivalent(facts,p,['rules','routeHash','total','estimate'])||
  facts.steps.length!==p.steps.length||!!facts.holdout!==!!p.cohort)return false
 if(p.cohort&&(!equivalent(facts.holdout,p.cohort,holdoutFields)||facts.holdout.eligible!==!!p.cohort.stamp))return false
 return facts.steps.every((s,i)=>equivalent(s,p.steps[i],['sample','target','slot','round','reuse','source']))
}

export function checkedFacts(input,p,targets){
 if(!matchesRange(input,p)||!p.revision||!p.rules||!p.routeHash||p.columns?.length!==p.targets.length+(p.basis?1:0)||
  p.fingerprints?.length!==p.samples.length||!p.benchmark||
  p.basisRuns?.length!==(p.basis?p.steps.length:0)||p.origins?.length!==(p.selection?p.steps.length:0))
  throw Error('返回的题单或列与当前计划不一致，请重新核对。')
 let reserve=0
 const selected=new Set(input.selection?.runs||[])
 for(const [i,c] of p.columns.entries()){
  if(c.slot!==String.fromCharCode(65+i)||c.inputs.length!==p.samples.length)throw Error('独立输入与版本列不一致。')
  if(i===0&&p.basis)continue
  const id=p.targets[i-(p.basis?1:0)],price=amount(targets.get(id)?.reserve)
  const calls=p.steps.filter(s=>s.slot===c.slot&&!s.reuse).length
  if(c.target!==id||calls&&(price===null||price!==amount(c.unit)))throw Error('版本或预留费用已变化，请刷新计划后再核对。')
  reserve+=Math.round(price*1e6)*calls
 }
 if(reserve!==Math.round(p.estimate*1e6))throw Error('预留费用与新发步骤不一致。')
 for(const [i,s] of p.steps.entries()){
  const basis=p.basisRuns[i],original=p.origins[i]
  if(p.basis&&(!basis?.run||basis.index!==i||basis.target!==p.columns[0].target||basis.slot!==p.basisSlot))
   throw Error('基线投递与原列不一致。')
  if(!p.selection)continue
  const linked=p.basis&&p.selection.job===p.basis
  if(!original?.run||original.index!==i||original.link!==s.source||
     (linked?original.run!==basis.run:original.slot!==s.slot||original.target!==s.target))
   throw Error('指定投递与原版本不一致。')
  const chosen=selected.delete(original.link)||linked&&selected.delete(original.run)
  if(!!chosen===s.reuse)throw Error('指定投递与引用范围不一致。')
 }
 if(selected.size)throw Error('指定的原投递未全部展开。')
 return p
}

export function checkedReference(goal,r){
 if(!r||!(/^[B-E]$/).test(goal.candidate)||r.id!==goal.reference||r.candidate!==goal.candidate||!r.revision||!r.rows?.length||!r.lineage||
   (goal.side==='b'&&!r.paired))throw Error('历史参照或候选列不一致，请重选来源。')
 const duplicates=new Set()
 for(const row of r.rows){
  const key=JSON.stringify([row.sample,row.round])
  if(duplicates.has(key))throw Error('历史记录含重复题次，请核对原报告。')
  duplicates.add(key)
  if(row.a&&!r.basis&&(row.a.slot!=='A'||row.a.target!==r.targets[0])||
    row.b&&(row.b.slot!==r.candidate||row.b.target!==r.targets[r.basis?0:r.candidate.charCodeAt(0)-65]))
   throw Error('原始投递与历史列不一致，请重新选择。')
 }
 const ancestor=r.lineage.batches.filter(x=>x.id===r.id)
 const firstPass=completeReports(r.lineage,ancestor).length===1
 return {...r,firstPass,truncated:r.lineage.truncated}
}
