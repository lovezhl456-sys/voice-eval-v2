import {quality,opinions,timely,contentLoss} from '../answers/quality.js'

// 两类判断各自计算。辅助观察只用于本视图，不能放进人工判断对象。
function reading(v,entry){
 if(!v?.scan.required)return null
 const recorded=v.take.status==='DONE'
 const done=recorded&&v.scan.evidence
 let kind=quality(v),label=opinions[v.human?.decision]||''
 if(!done){kind='pending';label='缺证'}
 else if(entry){
  if(['COMPLETE','NECESSARY'].includes(entry.decision))kind='ok'
  else if(['CHECK_TASK','UNKNOWN'].includes(entry.decision))kind='pending'
  else kind='miss'
  label=opinions[entry.decision]
 }
 return {kind,label:label||(kind==='miss'?'无声':'待核'),timed:recorded&&timely(v),
  scored:recorded&&['TIMELY','PASS','EARLY','LATE','SILENT','WRONG'].includes(v.take.result?.verdict),
  gap:!done,human:!!v.human,side:v.side}
}
export function inspect(pair,notes){
 const x=pair.versions.find(v=>v.side==='A'),y=pair.versions.find(v=>v.side!=='A')
 const a=reading(x,notes?.[x?.id]),b=reading(y,notes?.[y?.id])
 const topic=notes?.[y?.id]||notes?.[x?.id]
 const fixed=!!(a?.scored&&b?.scored&&!a.timed&&b.timed)
 const both=!!(a&&b&&a.kind!=='pending'&&b.kind!=='pending')
 const lost=both&&a.kind==='ok'&&b.kind==='miss', gain=both&&a.kind==='miss'&&b.kind==='ok'
 const sign=!!(!notes&&y&&contentLoss(y)==='suggested')
 return {a,b,fixed,both,lost,gain,sign,number:topic?.number,topic:topic?.topic,
  conflict:!!(fixed&&b.kind==='miss'),pending:b?.kind==='pending',missing:!!(a?.gap||b?.gap),
  risk:!!(lost||sign||fixed&&b.kind!=='ok'||b?.kind==='miss'||x?.conflict||y?.conflict||y?.scan.cut)}
}
export const picks={
 focus:d=>d.fixed,risk:d=>d.risk,loss:d=>d.lost||d.sign,gain:d=>d.gain,resolved:d=>d.fixed&&d.b.kind==='ok',
 conflict:d=>d.conflict,uncertain:d=>d.fixed&&d.pending,unheard:d=>d.pending,known:d=>d.both,
 missed:d=>d.b?.kind==='miss',onTime:d=>d.b?.timed,both:d=>d.b?.timed&&d.b.kind==='ok',
 former:d=>d.a?.timed&&d.a.kind==='ok',lateA:d=>d.a?.timed,excluded:d=>!d.both
}
export function totals(entries){
 const rows=entries.filter(x=>x.a||x.b)
 const counts=Object.fromEntries(Object.entries(picks).map(([k,fn])=>[k,rows.filter(fn).length]))
 const by=key=>{
  const list=rows.map(x=>x[key]).filter(Boolean)
  return {n:list.length,human:list.filter(x=>x.human).length,ok:list.filter(x=>x.kind==='ok').length}
 }
 return {...counts,a:by('a'),b:by('b'),n:rows.length}
}
