import {app,api,outcomes} from '../ui.js'

export const names={REPLY:'接话',WAIT:'等待',STOP:'打断',CONTINUE:'附和',ASR:'识别'}
export const decision=k=>outcomes[k]||'未计分'
export const tone=k=>['PASS','TIMELY'].includes(k)?'green':!k||['REVIEW','NO_OVERLAP'].includes(k)?'amber':'red'
export function route(job,slot='B',run='',page=0){
 const part=page==='all'||Number(page)>0?'~'+page:''
 return 'labels/timing/'+job+'~'+slot+(run||part?'~'+run:'')+part
}
export const pairLabels={lost:'通过 → 异常',fixed:'异常 → 通过',both:'两版均异常',stable:'两版均通过',unknown:'待核或缺证据'}
export const checks={
 all:['全部',()=>true],
 changed:['结论变化',v=>v.changed],
 overlap:['续说抢答',v=>v.resumed],
 edge:['临界',v=>v.edge],
 review:['待核',v=>v.unknown],
 issue:['异常',v=>v.issue]
}

function evaluate(take,check,slot,name){
 const detail=check.timing?.result
 const previous=take.result?.verdict
 const valid=!!check.waves
 const verdict=detail?.verdict||(valid?previous:null)
 const changed=valid&&previous!==verdict
 const edge=!!check.timing?.changes.length
 const issue=!!verdict&&tone(verdict)==='red'
 const unknown=!verdict||tone(verdict)==='amber'
 const resumed=detail?.action==='WAIT'&&verdict==='EARLY'&&detail.focusMs>=detail.endMs
 return {take,slot,check,detail,verdict,previous,changed,edge,issue,unknown,resumed,name,
  rank:resumed?6:changed&&issue?5:edge?4:changed?3:issue?2:unknown?1:0}
}

// 按同一题次的两通复核结果配对。任一侧待核或未形成可用证据时，不推断另一版已改善。
export function pairResult(versions){
 const [a,b]=versions
 if(!a||!b||a.slot!=='A'||b.slot==='A'||a.check.action!==b.check.action||
    !!a.detail?.requireReply!==!!b.detail?.requireReply)return 'unknown'
 const score=v=>!v.check.waves?0:['TIMELY','PASS'].includes(v.verdict)?1:
  ['EARLY','SILENT','LATE','MISSTOP','MISSED'].includes(v.verdict)?-1:0
 const x=score(a),y=score(b)
 if(!x||!y)return 'unknown'
 return x===1?y===1?'stable':'lost':y===1?'fixed':'both'
}

// 同一条旧通话可能被补跑报告再次引用。只取一次双轨，仍按原题次并排展示。
export async function review(job,rows,slot,rev,progress){
 const ids=[...new Set(rows.flatMap(r=>[r.a?.id,r.b?.id]).filter(Boolean))]
 const done=new Map()
 for(let offset=0;offset<ids.length;offset+=12){
  if(rev!==app.revision)return null
  const results=await api('timing/review',ids.slice(offset,offset+12))
  for(const v of results)done.set(v.id,v)
  progress(done.size,ids.length)
 }
 return rows.map(row=>{
  const versions=[row.a,row.b].map((t,k)=>t&&evaluate(t,done.get(t.id),k?slot:'A',job.names[t.target])).filter(Boolean)
  return {...row,versions,pair:pairResult(versions),rank:Math.max(0,...versions.map(t=>t.rank)),kind:versions.find(v=>v.check.action)?.check.action}
 }).sort((a,b)=>b.rank-a.rank||a.n-b.n)
}

export function timingExport(rows,job,scope){
 // 只导出判据和位置，不含音轨、用户原话、题名、指令或身份信息。
 const safe=rows.flatMap(row=>row.versions.map(v=>({
  number:row.n+1,round:row.round,slot:v.slot,action:row.kind,original:v.previous??null,pair:scope.paired?row.pair:null,
  result:v.verdict??null,observation:v.detail??null,sensitivity:v.check.timing?.changes||[],
  note:v.check.notice
 })))
 const blob=new Blob([JSON.stringify({originalRules:job.plan.rules,reviewRules:'audio-9.2',scope,items:safe},null,2)],{type:'application/json'})
 const anchor=document.createElement('a')
 anchor.href=URL.createObjectURL(blob)
 anchor.download='时序复核-'+new Date().toISOString().slice(0,10)+'.json';anchor.click()
 setTimeout(()=>URL.revokeObjectURL(anchor.href),1000)
}
