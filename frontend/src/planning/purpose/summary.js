import {esc} from '../../ui.js'
import {targetIndex} from '../catalog.js'
import {windowAt} from './evaluate.js'
import {purposes} from './data.js'
import {amount} from '../scope.js'

export const money=value=>amount(value)===null?'待核对':'$'+Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6})
export const short=id=>id?.slice(-6)||'待核对'
export function version(id,full=false){
 const t=targetIndex().get(id)
 return t?t.name+' · '+(full||t.revision.length<=16?t.revision:'…'+short(t.revision)):id?'版本 '+short(id):'未选'
}
export function ratio(lane,count=lane.positions.length){
 return !lane.issues||!lane.slot?'待核对':lane.issues.length?count+'/'+lane.issues.length:'不适用'
}
export const upper=l=>l.ceiling===null?'待核对':l.ceiling+'/'+l.rows.length
export const range=l=>l.positions.length?'第 '+l.positions[0]+' 通'+(l.positions.length>1?'至第 '+l.positions.at(-1)+' 通':''):'—'
export const goalSlot=g=>g.side==='b'?g.candidate:'A'
export const lockNote=p=>p.basis||p.selection?
 (p.basis?'原 '+p.basisSlot+' 版 → 本次 A 引用。':'')+
 (p.selection?('指定 '+p.selection.runs.length+' 通新发。'):'')+'原题次和顺序锁定，换题需另建。':''

// 引用的来源由实际投递决定，不从计划列名或分析参照推断。
export function deliveryText(d){
 if(!d)return '投递待核对'
 const origin=d.slots.map(s=>s?'原 '+s:'待核对').join('、')
 return (d.reused?'引用 '+d.reused+' 通，':'')+'新发 '+d.fresh+' 通'+(origin?'（引用来源 '+origin+'）':'')
}
function versions(view){
 const {checked:l,peer}=view,d=l.delivery
 let check=l.changed==null?'受检版本待核对':l.changed?'受检版本已换':'受检版本未变'
 if(l.changed===false&&d.fresh&&!d.reused&&view.across.matched===d.fresh)check='受检侧计划同版复跑'
 if(d?.reused)check+=d.fresh?'，部分新发':'，仅引用'
 const limit=view.bothChanged?'两侧均换，只观察差异，不能单独归因':
  !view.controlled?peer.changed?'对照版本已换，不能单独归因':'缺少同版对照，先核对变化':
  peer.changed===false?'对照保持同版':'单路观察'
 return check+'。'+limit
}

const count=(n,unit)=>n==null?'待核对':n+' '+unit
export function sameBatchText(v){
 const p=v.within
 const role='同批比较 · 本次 A 对 '+(v.goal.versus||'B')
 if(p.total==null)return role+' · 缺少另一列'
 const pairs=p.paired==null?'配对待核对':'可配对 '+p.paired+'/'+p.total+' 题次'
 return role+' · '+pairs+' · 同批共同独立输入 '+count(p.intersection,'个')
}
export function crossBatchText(v){
 const x=v.across,l=v.checked
 const role='跨批 · 原 '+l.original+' → 本次 '+(l.slot||'待选')
 const matches=x.matched==null?'匹配待核对':'匹配 '+x.matched+' 题次'
 return role+' · '+matches+'（原 '+count(x.prior,'题次')+'，本次 '+count(x.current,'题次')+'）'
}
function comparisonLines(v){
 const x=v.across
 if(!x)return [sameBatchText(v)]
 const limits=[]
 if(x.matched==null)limits.push(!v.checked.slot?'未选对应列':x.prior==null?'缺少历史列':'题次标识、指纹或实际输入缺失')
 if(v.sameRoute!==true)limits.push(v.sameRoute===false?'线路不同':'线路待核对')
 if(v.sameRules!==true)limits.push(v.sameRules===false?'判据不同':'判据待核对')
 if(v.reference.truncated)limits.push('历史链截断，首轮待核')
 const counts='仅原批 '+count(x.priorOnly,'题次')+' · 仅本次 '+count(x.currentOnly,'题次')+
  ' · 跨批共同独立输入 '+count(x.intersection,'个')
 const lines=[crossBatchText(v),counts]
 if(limits.length)lines.push(limits.join('，')+'。题次重合不代表可判。')
 lines.push(sameBatchText(v))
 return lines
}

export function headline(data,n){
 const {plan,goal:g,facts:p,view:v,reference:r,formal,problems}=data
 if(problems.length)return [problems[0],'保留当前题单，预留与可判范围待核对。']
 if(!plan.samples.length)return ['先选择录音。']
 if(!p){
  const issues=r?.rows.filter(x=>x[g.side]?.verdict==='EARLY')
  return [r?'参照 '+short(r.id)+' · 原 '+goalSlot(g)+' 版抢答 '+issues.length+' 题次':'已选 '+plan.samples.length+' 题',
   '请选择被测版本，再核对新发顺序与预留。']
 }
 if(formal)return [formal.range?'120 题范围齐全，尚未验收':'基准匹配 '+p.benchmark.matched+'/120 · 范围未齐',
  formal.gaps.length?'有 '+formal.gaps.length+' 项限制，'+formal.gaps[0]+'。':'等待实际结果、复听和人工核对。']
 if(!r)return g.kind==='compare'?comparisonLines(v):['历史参照待核对','选择一份历史报告，查看原问题与同类对照。']
 const l=v.checked,issues=[]
 if(!l.issues?.length)issues.push(l.issues&&l.historical?'原 '+l.original+' 版无抢答，覆盖不适用':'原受检列待核对')
 else{
  const at=windowAt(v,n)[v.lanes.indexOf(l)]
  issues.push('原 '+l.original+' 版抢答 · 计划覆盖 '+ratio(l))
  issues.push('前 '+n+' 通覆盖 '+ratio(l,at.covered)+(l.positions.length?'，第一道在第 '+l.positions[0]+' 通。':'。'))
 }
 const pair=comparisonLines(v)
 const lines=g.kind==='compare'?[...pair,...issues]:[...issues,...pair]
 const activity=[v.checked,v.peer].filter(a=>a.slot).map(a=>'本次 '+a.slot+' '+deliveryText(a.delivery))
 if(activity.length)lines.push(activity.join(' · '))
 lines.push('参照 '+short(r.id)+' · '+versions(v))
 lines.push((v.whole?'原序同题':'专项观察')+' · 前后时序上限 '+upper(l)+
   (v.controlGaps.length?'，同类对照缺 '+v.controlGaps.length+' 道':''))
 return lines
}
export function compact(data,n){
 const lines=headline(data,n)
 const lock=lockNote(data.plan)
 const ledger=data.facts?ledgerText(data.view):''
 return `<div class="purpose-mini"><strong>${esc(lines[0])}</strong>
  ${lines.slice(1).map(s=>'<p>'+esc(s)+'</p>').join('')}
  ${lock?'<p>'+esc(lock)+'</p>':''}${ledger?'<small>'+esc(ledger)+'</small>':''}</div>`
}
export function ledgerText(v){
 const p=v.facts,refs=p.steps.length-p.total+p.basisRuns.length
 return '新发 '+p.total+' 通 · 引用 '+refs+' 通 · 计划预留 '+money(p.estimate)
}
export function confirmNote(data,n){
 return '<div id="purposeConfirmed"><b>'+purposes[data.goal.kind]+'</b>'+compact(data,n)+
  '<p class="small">仅说明计划范围。可判结果、实际费用与验收结论须在执行后核对。</p></div>'
}
