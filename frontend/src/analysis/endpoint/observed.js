// 与原报告同一批次、同一遍。仅用已判定的原实播结果，网关门控记录不能补成起声。
const known=new Set(['EARLY','PASS','TIMELY','SILENT','LATE','WRONG'])
const gates=new Set(['realtime.gate.continued','realtime.gate.revoked','realtime.gate.withdrawn'])
function actual(take){
 const r=take?.result
 const valid=take?.status==='DONE'&&!!take.assistant&&known.has(r?.verdict)
 const gate=!!r?.events?.some(e=>gates.has(e.type))
 const turn=r?.turns?.[0]
 const clock=Number.isSafeInteger(turn?.endMs)&&turn.endMs>=0&&Number.isSafeInteger(turn.voiceMs)&&turn.voiceMs>=0&&turn.voiceMs-turn.endMs===turn.waitMs
 const timed=valid&&clock&&turn.waitMs>=0&&!['EARLY','SILENT'].includes(r.verdict)
 return {valid,verdict:valid?r.verdict:null,take:take?.id,gate,
  end:clock?turn.endMs:null,wait:timed?turn.waitMs:null,early:valid&&r.verdict==='EARLY',
  silent:valid&&r.verdict==='SILENT',late:valid&&r.verdict==='LATE'}
}

export function observations(job,records){
 const grouped=new Map()
 for(const r of records){
  if(!grouped.has(r.sample))grouped.set(r.sample,[])
  grouped.get(r.sample).push(r)
 }
 return job.rows.flatMap((row,i)=>{
  const list=grouped.get(row.sample)
  if(!list)return []
  const a=actual(row.a),b=job.paired?actual(row.b):null
  const kind=list.some(x=>x.kind==='pause')?'pause':'end'
  const common=a.valid&&(!b||b.valid)
  const after=common&&a.wait!==null&&(!b||(b.wait!==null&&a.end===b.end))
  return [{number:i+1,round:row.round,sample:row.sample,kind,lang:list.every(x=>x.lang===list[0].lang)?list[0].lang:'',
   source:list.every(x=>x.source===list[0].source)?list[0].source:'unknown',
   a,b,common,after,auto:kind==='pause'&&!list.some(x=>x.kind==='end'||x.source==='record')}]
 })
}

export function stats(rows,side){
 const same=rows.filter(x=>x.common)
 const n=same.length
 const count=k=>same.filter(row=>row[side][k]).length
 const wait=rows.filter(r=>r.after).map(r=>r[side].wait).sort((a,b)=>a-b)
 const m=Math.floor(wait.length/2)
 return {n,early:count('early'),silent:count('silent'),late:count('late'),short:rows.length-n,
  gate:same.filter(row=>row[side].gate&&!row[side].early).length,
  rate:n?100*count('early')/n:null,delayN:wait.length,
  wait:!wait.length?null:wait.length%2?wait[m]:(wait[m-1]+wait[m])/2}
}
