// 原判分组只取当前报告。听点缺失、播出风险和人工判断互不推导。
import {validOutcome} from '../data.js'
import {comparable} from '../provenance/retry.js'

export const reasons={answer:'无可判回答',timing:'需要复核',failed:'执行失败',other:'其他缺口',known:'原判已明确'}
export const supports=metric=>metric?.paired&&['unknown','known'].includes(metric.key)
export function reason(item){
 if(comparable(item))return 'known'
 const text=item.second?.official?.reason||''
 if(item.cells.some(c=>c.failed)||text.includes('执行失败'))return 'failed'
 if(text.includes('复核'))return 'timing'
 if(text.includes('无可判回答'))return 'answer'
 return 'other'
}
export const sourceLabel={CURRENT:'已关联',MISSING:'无对应语义草稿',STALE:'标注版本或选区已变化',AMBIGUOUS:'关联多份原标注',BLOCKED:'原标注用途或争议待核',UNRELATED:'未关联需答语义判据'}
export const rowId=item=>JSON.stringify([item.row.sample,item.row.fingerprint,item.row.round,...item.cells.map(c=>c.run?.id)])
export const sideId=c=>c.run?.id||''
export const opinionKey=(c,t)=>JSON.stringify([c.run.id,c.state.stamp,t.turn,t.rule?.revision||0,t.last?.revision||0,c.current?.id||'',t.judge?.id||''])
const answers=new Set(['DIRECT','CLARIFY','PARTIAL','OFF_TOPIC','GENERAL','NO_AUDIO'])
// 单侧旧记录允许查阅。只有仍指向当前实播、定位、判断依据、要点的意见才能带入表单。
export function currentOpinion(cell,t){
 const last=t?.last
 if(!last||!cell.done||!cell.state?.eligible||!cell.state.stamp)return false
 return !!(last.revision>0&&last.turn===t.turn&&last.value?.reviewer?.trim()&&
  (t.rule?.revision||0)===last.value.rubricVersion&&(!t.rule||t.rule.turn===t.turn)&&
  (last.source||'')===(cell.current?.id||'')&&(last.judge||'')===(t.judge?.id||''))
}
export function confirmed(cell,t){
 return !!(t?.needsAnswer&&t.rule?.revision>0&&currentOpinion(cell,t)&&answers.has(t.last.value.outcome))
}
// 单题直达时也要冻结已有完成量。两侧均有当前意见的题次才可能进入初始交集，
// 仍须取回相应输入身份和轮数，再由 evaluatePair 核验。打开清单或连续核对时批量补齐。
export function initialScope(items,n){
 if(!n)return items
 return items.filter(item=>item.n===n||item.cells.every(c=>c.turns.some(t=>confirmed(c,t))))
}
function inspectSide(c,binding){
 const turns=c.turns.filter(t=>t.needsAnswer)
 const current=turns.filter(t=>currentOpinion(c,t))
 const valid=current.filter(t=>confirmed(c,t))
 const stale=turns.some(t=>t.last&&!current.includes(t))
 const full=!!binding&&binding.turns===c.turns.length&&turns.length>0&&turns.length===valid.length
 return {c,binding,turns,current,valid,full,stale,tail:c.risks.has('tail')||c.turns.some(t=>t.tailRisk),
  positive:valid.filter(t=>validOutcome(t.last.value.outcome)).length,
  complete:current.filter(t=>t.last.value.playback==='COMPLETE').length,
  local:!!c.current,cue:turns.some(t=>Number.isFinite(t.result?.cue?.useful?.ms)),
  key:turns.some(t=>Number.isFinite(t.result?.cue?.key?.ms))}
}
function exclusions(item,sides){
 const [a,b]=sides
 if(!b)return '单列记录'
 if(item.group==='ASR')return '纯识别题'
 if(['HOLD','ACTION'].includes(item.group))return '无实答要求'
 if(sides.some(s=>s.c.failed))return '执行失败'
 if(sides.some(s=>!s.c.done||!s.binding||!s.c.state?.eligible||!s.c.run.caller||!s.c.run.assistant))return '双轨或投递依据不足'
 if(a.binding.run===b.binding.run)return '两侧沿用同一投递'
 if(!a.binding.input||a.binding.input!==b.binding.input)return '实际输入不同或缺失'
 if(sides.some(s=>s.binding.turns!==s.c.turns.length||!s.binding.turns||
      s.c.turns.some((t,i)=>t.turn!==i+1))||a.binding.turns!==b.binding.turns||
      a.c.turns.some((t,i)=>t.needsAnswer!==b.c.turns[i]?.needsAnswer))return '轮次缺失或无法对应'
 if(!a.turns.length)return '无实答要求'
 return ''
}
export function evaluatePair(item,facts){
 const source=facts.sources.get(item.row.sample)
 const sides=item.cells.map(c=>inspectSide(c,facts.bindings.get(sideId(c))))
 const blocked=exclusions(item,sides)
 const [a,b]=sides
 const rules=!blocked&&a.turns.every((t,i)=>t.rule?.revision>0&&t.rule.revision===b.turns[i].rule?.revision)
 const both=!!rules&&sides.every(s=>s.full)
 const decided=sides.filter(s=>s.full).length
 return {item,id:rowId(item),sides,source,reason:reason(item),blocked,rules,original:comparable(item),both,
  one:!blocked&&decided===1,stale:sides.some(s=>s.stale),
  missingRule:!blocked&&!rules,tail:sides.some(s=>s.tail),cues:sides.filter(s=>s.cue).length,
  local:sides.filter(s=>s.local).length,finished:both&&sides.every(s=>s.complete===s.valid.length)}
}
export function nextSide(pair){
 // 先定位尚未留下当前意见的侧，再回到明确标为待核的轮次。
 for(const field of ['current','valid']){
  for(const s of pair.sides){
   const t=s.turns.find(t=>!s[field].includes(t))
   if(t)return {side:s.c.k,turn:t.turn}
  }
 }
 const s=pair.sides.find(s=>s.c.done&&s.c.run?.mixed)||pair.sides[0]
 return {side:s.c.k,turn:s.c.turns[0]?.turn||1}
}
