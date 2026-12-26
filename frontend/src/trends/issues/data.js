// 同一响应内的实际输入只用数字标识。刷新后重新配对，不能拿上次的序号验证本次证据。
export function expand(data){
 const {profiles,topics,runs}=data
 if(profiles&&topics){
  for(const r of runs)Object.assign(r,profiles[r.profile],topics[r.topic])
 }
 data.byId=new Map(runs.map(r=>[r.id,r]))
 return data
}

export const same=(r,p)=>r.scope===p.scope||(
 r.scope.mode===p.scope.mode&&r.scope.kind===p.scope.kind&&r.scope.family===p.scope.family&&
 r.scope.scene===p.scope.scene&&r.scope.rules===p.scope.rules&&r.scope.route===p.scope.route)
const identical=(r,p)=>r.sample===p.sample&&r.round===p.round&&r.input===p.input&&same(r,p)
const passes=(r,k)=>{
 if(r.reference||r.status!=='DONE'||r.symptoms.includes(k))return false
 if(k==='ERROR')return !['NONE','ERROR','REVIEW','NO_OVERLAP'].includes(r.verdict)
 if(k==='WRONG')return r.verdict==='PASS'&&r.matched===true
 if((k==='MANUAL'||k==='REVIEW_NOTE')&&!(r.duration>0))return false
 return r.verdict==='PASS'||r.verdict==='TIMELY'
}
// 仅列出可能符合条件的新采记录，写入时始终由服务端复核。
export function candidates(run,card,{byId,runs}){
 if(run.scope.route.startsWith('未知')||run.scope.rules==='未知')return []
 const previous=card.checks[run.id]
 if(previous&&!byId.has(previous))return []
 const earlier=byId.get(previous)||run
 let at=earlier.at
 const used=new Set([run.job,earlier.job])
 for(const link of card.links){
  const item=byId.get(link.run)
  if(!item)return []
  if(!identical(run,item))continue
  if(item.at>at)at=item.at
  used.add(item.job)
 }
 return runs.filter(r=>r.at>at&&!used.has(r.job)&&identical(run,r)&&passes(r,card.symptom)).reverse()
}

export function pageSteps(steps,index=0){
 const limit=60
 const pages=Math.max(1,Math.ceil(steps.length/limit))
 const page=Math.max(0,Math.min(index,pages-1))
 const end=steps.length-page*limit
 return {page,pages,rows:steps.slice(Math.max(0,end-limit),end).reverse()}
}
