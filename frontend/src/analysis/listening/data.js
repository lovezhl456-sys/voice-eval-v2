// 使用用例指纹、遍次和线路配对，不按题号、标题或结果是否成功强行拼接。
export const tags={ok:'答到要点',early:'提前接话',missing:'缺少有效回复',object:'对象偏离',condition:'漏掉条件',
 clarify:'必要澄清',repeat:'重复确认',claim:'无依据的承诺',unclear:'需复听',hold:'按要求等待',cut:'收音截断',
 format:'格式偏差',failed:'通话失败',late:'接话超时',partial:'只回答一部分',stale:'沿用旧要求',pending:'缺少证据'}
const key=r=>JSON.stringify([r.sample,r.fingerprint,r.round])
const pinned=(r,x)=>x&&x.run===r.id&&x.caller===r.caller&&x.assistant===r.assistant
function take(job,item){
 if(!item)return null
 const hint=job.listening?.items?.[item.id]
 return {job:job.id,name:job.names?.[item.target]||item.slot,run:item,hint:pinned(item,hint)?hint:null}
}
export function pairRows(latest,prior,side){
 if(!['AB','A','B'].includes(side))return []
 if(side!=='AB'&&(!prior||prior.id===latest.id||!prior.plan?.routeHash||
   prior.plan.routeHash!==latest.plan?.routeHash||latest.mode!==prior.mode||
   JSON.stringify(latest.plan.rules)!==JSON.stringify(prior.plan.rules)))return []
 const peers=new Map()
 if(side!=='AB')for(const r of prior.rows)peers.set(key(r),peers.has(key(r))?null:r)
 return latest.rows.map((r,i)=>{
  const slot=side.toLowerCase()
  const a=side==='AB'?take(latest,r.a):take(prior,peers.get(key(r))?.[slot])
  const b=take(latest,r[side==='AB'?'b':slot])
  const same=a&&b&&a.run.id===b.run.id
  const pairable=!!(r.fingerprint&&a?.run.mixed&&b?.run.mixed&&!same)
  return {n:i+1,sample:r.sample,title:r.title,round:r.round,tracks:[a,b],pairable,same}
 })
}
export function anchor(track){
 const {hint,run}=track
 const events=run.result?.events||[]
 const at=type=>events.find(x=>x.type===type)?.ms
 const early=at('label.early')
 const onset=at('output.first')
 const mark=hint?.pointMs??early??hint?.usefulMs??onset
 return Number.isFinite(mark)&&mark>=0&&mark<run.result?.durationMs?mark:null
}
export function delay(h,field){
 if(!Number.isFinite(h?.endMs)||!Number.isFinite(h?.[field]))return null
 return h[field]-h.endMs
}
export function windowMs(center,duration){
 if(!Number.isFinite(center)||center<0||center>=duration)return null
 return [Math.max(0,center-2000),Math.min(duration,center+2000)]
}
