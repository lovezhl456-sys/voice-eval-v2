import {sameOrder} from './draft-store.js'
import {amount} from './scope.js'

// 服务端决定实际投递顺序和引用。这里核对返回的计划范围，不能用过期响应拼装新授权。
export function matchesPreview(input,p){
 return !!p?.signature&&p.title===input.title&&matchesRange(input,p)
}

export function matchesRange(input,p){
 if(!p||amount(p.estimate)===null||!Array.isArray(p.steps)||!p.steps.length||
    p.mode!==input.mode||p.repeats!==input.repeats||
    (p.basis||'')!==(input.basis||'')||(p.basisSlot||'')!==(input.basisSlot||'')||
    !sameOrder(input.targets,p.targets||[])||!Array.isArray(p.samples)||
    (input.mode==='INBOUND'?p.samples.length!==1:!sameOrder(input.samples,p.samples)))return false
 if(!!p.selection!==!!input.selection||p.selection&&(p.selection.job!==input.selection.job||
   !sameOrder(input.selection.runs,p.selection.runs||[])))return false
 const available=new Set(p.samples),seen=new Set(),delivered=new Set()
 let fresh=0
 for(const step of p.steps){
  const position=p.targets.indexOf(step.target)
  const slot=p.basis?'B':String.fromCharCode(65+position)
  if(!available.has(step.sample)||position<0||step.slot!==slot||
     !Number.isInteger(step.round)||step.round<1||step.round>p.repeats)return false
  const key=JSON.stringify([step.sample,position,step.round])
  if(seen.has(key))return false
  seen.add(key);delivered.add(step.sample)
  if(!step.reuse)fresh++
 }
 if(fresh!==p.total||fresh===0||delivered.size!==available.size)return false
 if(input.selection)return fresh===input.selection.runs.length
 return fresh===p.steps.length&&(!!p.basis||fresh===available.size*p.targets.length*p.repeats)
}
