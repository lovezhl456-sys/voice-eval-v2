import {choose} from '../../planning/purpose/selections.js'
import {loadDraft,replacementNote} from '../../planning/handoff.js'
import {go,app} from '../../ui.js'
import {lane,slot} from './range/selection.js'
import {validOutcome} from './data.js'

export function scoped(v,key,side){
 if(key==='focus'){
  const cell=c=>c&&({done:c.done,early:c.early,v:c.v,
   invalidAnswer:c.turns.some(t=>t.h&&t.needsAnswer&&!validOutcome(t.h.outcome))})
  const rows=v.rows.map(x=>({sample:x.row.sample,group:x.group,a:cell(x.first),b:cell(x.second),
   normal:x.common&&x.cells.every(c=>['TIMELY','PASS'].includes(c.v))}))
  return choose(rows,side==='b'&&v.job.paired?'b':'a').ids
 }
 if(key==='regular'){
  const groups=new Set()
  return v.rows.filter(x=>{
   const t=x[side==='b'?'second':'first']
   const key=x.group+(t?.early?'-early':t?.failed?'-failed':t?.known?'-known':'-check')
   if(groups.has(key))return false
   groups.add(key);return true
  }).map(x=>x.row.sample)
 }
 return v.job.plan.samples
}
export function makeDraft(ctx,key,picked){
 const view=key==='picked'?ctx.view:ctx.prior||ctx.view
 if(ctx.referenceNote&&key!=='picked')throw Error('基线不可用，请先重新核对版本范围')
 const samples=key==='picked'?picked.samples:[...new Set(scoped(view,key,lane(ctx)))]
 if(!samples.length)throw Error('当前范围没有可复测的用例')
 const catalog=new Set(app.samples.map(s=>s.id))
 if(samples.some(id=>!catalog.has(id)))throw Error('部分原始用例已不可选，请核对用例库后再试。')
 const label={picked:'筛选复测',focus:'原错题与同类对照',regular:'分组日常检查',all:'同批完整对照'}[key]
 const side=slot(ctx)
 const source=key==='picked'?picked.metric.paired?'A 对 '+view.candidate:ctx.filters.side||picked.metric.lane||'全部版本':side+' 版'
 const count=key==='picked'?picked.items.length+' '+picked.metric.unit+' → 去重后 ':'共 '
 const repeats=view.job.plan.repeats
 if(!confirm(label+' · '+source+'（受检 '+side+'）\n'+count+samples.length+' 题。按原计划每题 '+repeats+' 遍，每版 '+samples.length*repeats+' 题次。'+
  replacementNote()+'不沿用发送授权，下一页需选择被测版本。'))return
 const purpose={onDemand:!['focus','all'].includes(key),
  kind:'verify',anchor:ctx.view.job.id,reference:view.job.id,candidate:ctx.view.candidate,
  side:lane(ctx),versus:'B',first:!!view.firstPass
 }
 loadDraft({title:(label+' · 受检 '+side+' · '+view.job.title).slice(0,80),samples,repeats:view.job.plan.repeats,mode:view.job.mode},'评测分析 · '+label+' · 受检 '+side,'auto',purpose)
 go('new')
}
