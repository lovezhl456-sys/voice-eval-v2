import {knownVerdict} from '../../analysis/inspection/data.js'
import {sameOrder} from '../draft-store.js'
import {focusSets,plannedControls} from './selections.js'

const stamp=(sample,round)=>JSON.stringify([sample,round])
const unique=list=>[...new Set(list)]
export const stateNames={fresh:'已安排新采',reused:'仅引用',missing:'未选',mismatch:'无法匹配'}
const gapName={REVIEW:'旧判待复听',MISSED:'旧判停声慢'}
function reason(c){
 if(!c?.run)return '无原投递'
 if(c.status!=='DONE')return c.status==='FAILED'?'原执行失败':'原投递未完成'
 if(!c.audio)return '无原助手音轨'
 return knownVerdict(c.verdict)?'':gapName[c.verdict]||'旧时序待核'
}

// 序位只从任务模块提供的实际展开读取。多列截点可能落在一个题次中间。
export function arrangement(facts){
 const bySample=new Map(facts.samples.map((s,i)=>[s,i]))
 const columns=facts.columns.map(c=>({...c,byKey:new Map(),fresh:[],calls:[]}))
 const bySlot=new Map(columns.map(c=>[c.slot,c]))
 const selection=new Map(facts.origins.map(r=>[r.index,r]))
 const order=[],keys=new Set()
 let count=0
 function add(slot,step,index,source,reused){
  const column=bySlot.get(slot),sample=bySample.get(step.sample)
  const id=stamp(step.sample,step.round)
  if(!column||sample==null||column.byKey.has(id))throw Error('题次重复或版本范围不一致，请重新核对。')
  const entry={...step,slot,target:column.target,index,sampleIndex:sample,fingerprint:facts.fingerprints[sample],
   input:column.inputs[sample],position:reused?null:++count,reuse:reused,origin:source}
  column.byKey.set(id,entry)
  column.calls.push(entry)
  if(!reused)column.fresh.push(entry)
  if(!keys.has(id)){keys.add(id);order.push(id)}
 }
 for(const r of facts.basisRuns)add('A',facts.steps[r.index],r.index,r,true)
 facts.steps.forEach((step,i)=>add(step.slot,step,i,selection.get(i),step.reuse))
 if(count!==facts.total)throw Error('新发数量与安排不一致，请重新核对。')
 // 以实际送入系统的条件分组。重复遍次只占一个用例位置。
 for(const c of columns){
  const groups=new Map()
  for(const call of c.calls){
   if(!call.input)continue
   if(!groups.has(call.input))groups.set(call.input,new Set())
   groups.get(call.input).add(call.sampleIndex)
  }
  c.distinct=new Set(groups.keys())
  c.duplicates=[...groups].filter(([,members])=>members.size>1).map(([input,members])=>({input,indices:[...members]}))
 }
 return {columns,bySlot,bySample,order,total:count}
}

function lane(column,ref,k,plan,compatible){
 const base={slot:column?.slot,target:column?.target,calls:column?.calls||[],fresh:column?.fresh||[],
  distinct:column?.distinct.size??null,k,original:k==='a'?'A':ref?.candidate||'B'}
 if(!ref||k==='b'&&!ref.paired)return {...base,issues:null,rows:[],positions:[],ceiling:null,gaps:[]}
 const rows=ref.rows.map((r,i)=>{
  const old=r[k],entry=column?.byKey.get(stamp(r.sample,r.round)),reasons=[]
  const incomplete=!r.sample||!r.fingerprint||!r.round||!old?.target||!old.input||
    !!entry&&(!entry.input||!entry.fingerprint||!entry.target)
  let state='fresh'
  if(incomplete){state='mismatch';reasons.push('缺少指纹、遍次或版本依据')}
  else if(!column){state='missing';reasons.push('未选对应版本')}
  else if(!entry){state='missing';reasons.push(plan.bySample.has(r.sample)?'未选原遍次':'未选原题')}
  else if(r.fingerprint!==entry.fingerprint){state='mismatch';reasons.push('用例指纹不同')}
  else if(old.input!==entry.input){state='mismatch';reasons.push('实际指令、编码或输入不同')}
  else if(entry.reuse){state='reused';reasons.push('仅引用原投递')}
  const prior=reason(old)
  if(prior)reasons.push(prior)
  if(!compatible)reasons.push('线路或判据待核')
  return {number:i+1,round:r.round,sample:r.sample,group:r.group,old,entry,state,incomplete,reasons,
   position:state==='fresh'?entry.position:null}
 })
 const issues=rows.filter(r=>r.old?.verdict==='EARLY')
 const positions=issues.map(x=>x.position).filter(Boolean).sort((a,b)=>a-b)
 const targets=unique(rows.map(r=>r.old?.target).filter(Boolean))
 const historical=targets.length===1?targets[0]:null
 const gaps=rows.filter(x=>x.reasons.length)
 const uncertain=!column||!compatible||!historical||rows.some(r=>r.incomplete)
 return {...base,rows,issues,positions,historical,gaps,ceiling:uncertain?null:rows.length-gaps.length,
  changed:historical&&column?historical!==column.target:null}
}

function pairing(first,second){
 const present=[],different=[]
 let intersection=null
 if(first&&second){
  intersection=[...first.distinct].filter(x=>second.distinct.has(x)).length
  for(const [key,a] of first.byKey){
   const b=second.byKey.get(key)
   if(b&&a.input&&a.input===b.input)present.push(a)
   else different.push(a)
  }
  for(const [key,b] of second.byKey)if(!first.byKey.has(key))different.push(b)
 }
 return {intersection,paired:present.length,different}
}

export function evaluate(facts,reference,goal){
 const plan=arrangement(facts)
 const a=plan.bySlot.get('A'),b=plan.bySlot.get(goal.versus||'B')
 const compatible=!!(reference?.rules&&reference.routeHash&&reference.rules===facts.rules&&
   reference.routeHash===facts.routeHash&&reference.mode===facts.mode)
 const lanes=[lane(goal.reverse?b:a,reference,'a',plan,compatible),lane(goal.reverse?a:b,reference,'b',plan,compatible)]
 const other=goal.side==='b'?0:1,checked=lanes[1-other],peer=lanes[other]
 const changed=checked.changed,controlled=peer.changed===false||!reference?.paired&&!b
 const bothChanged=!!(changed&&peer.changed)
 const blocks=[]
 const behavior=[],pending=[]
 let whole=false
 if(reference){
  const prior=reference.rows.map(r=>stamp(r.sample,r.round))
  const ordered=sameOrder(prior,plan.order)&&sameOrder(unique(reference.rows.map(r=>r.sample)),facts.samples)
  const selected=lanes.filter(l=>l.issues)
  whole=ordered&&compatible&&reference.repeats===facts.repeats&&reference.paired===!!b&&
   selected.every(l=>l.rows.every(r=>r.state==='fresh'))
  if(!ordered)blocks.push('题单、原遍次或顺序不同')
  if(!compatible)blocks.push('线路或计分规则不同或缺失')
  if(reference.truncated)blocks.push('历史记录截断，无法确认首次齐全汇总')
  if(!['COMPLETED','PARTIAL'].includes(reference.status))blocks.push('历史参照尚未完整结束')
  if(!reference.firstPass&&selected.some(l=>l.rows.some(r=>r.old?.reused)))blocks.push('历史引用未核实为首次齐全汇总')
  if(selected.some(l=>l.rows.some(r=>r.state==='mismatch')))blocks.push('部分输入无法匹配')
  if(reference.basis||facts.basis)blocks.push('包含执行基线引用')
  if(!whole)blocks.push('限逐题专项观察')
  if(facts.targets.length>2||reference.targets.length>2)blocks.push('多版本仅核对所选两列')
  if(changed===false)blocks.push('受检侧同版重试')
  if(changed===null)blocks.push('受检版本待核')
  if(!controlled)blocks.push(peer.changed?'对照版本也已改变':'缺少同版对照')
  if(!checked.issues?.length)blocks.push('无可核对的原抢答')
  if(checked.gaps.length)blocks.push('存在缺测、引用或时序证据缺口')
  if(reference.paired)reference.rows.forEach((r,i)=>{
   const item={...r,number:i+1}
   if(r.behavior&&r.behavior!=='不可判')behavior.push(item)
   else pending.push(item)
  })
 }
 const sets=reference?focusSets(reference.rows,goal.side,reference.paired):null
 return {facts,reference,goal,plan,lanes,checked,peer,whole,changed,controlled,bothChanged,compatible,blocks,sets,
  behavior,pending,...pairing(a,b),...plannedControls(sets,lanes)}
}

export function windowAt(view,n){
 const end=Math.min(view.plan.total,Math.max(0,Math.trunc(n)))
 return view.lanes.map(l=>({fresh:l.fresh.filter(x=>x.position<=end).length,
  covered:l.issues?l.positions.filter(x=>x<=end).length:null}))
}
