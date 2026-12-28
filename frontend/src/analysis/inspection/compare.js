import {key,quant,recorded,steadyState,validOutcome,delayOf} from './data.js'

export function related(items,id){
 const byId=new Map(items.map(r=>[r.id,r]))
 const root=r=>{
  const seen=new Set()
  while(r?.parent&&byId.has(r.parent)&&!seen.has(r.parent)){seen.add(r.id);r=byId.get(r.parent)}
  return r?.id
 }
 const here=byId.get(id)
 if(!here)return []
 return items.filter(r=>root(r)===root(here)&&r.scopeKey===here.scopeKey&&r.mode===here.mode&&r.rules===here.rules&&
  r.routeHash===here.routeHash&&r.rounds===here.rounds&&JSON.stringify(r.targets)===JSON.stringify(here.targets))
}

export function familyStats(view){
 const {job,history}=view
 const chain=related(history.batches||[],job.id),family=new Set(chain.map(b=>b.id))
 const entries=view.calls.map(cell=>{
  const attempts=cell.attempts.filter(t=>family.has(t.job))
  const [first,...retry]=attempts
  return {cell,attempts,first,retry,latest:attempts.at(-1),restored:first?.status==='FAILED'&&retry.at(-1)?.status==='DONE'}
 })
 return {chain,entries,first:entries.filter(e=>e.first),retried:entries.filter(e=>e.retry.length),restored:entries.filter(e=>e.restored),
  incomplete:history.truncated||!!chain.at(-1)?.parent||!!job.plan.basis}
}
export function baselineChoices(history,id){
 const now=history.batches.find(j=>j.id===id)
 if(!now)return []
 const relatives=new Set(related(history.batches,id).map(b=>b.id))
 return history.batches.filter(p=>p.id!==id&&steadyState(p.status)&&p.moment<now.moment&&
  p.mode===now.mode&&p.routeHash===now.routeHash&&p.rules===now.rules&&p.rules&&p.routeHash&&p.scopeKey===now.scopeKey&&p.rounds===now.rounds&&
  !relatives.has(p.id)&&!p.basis).sort((a,b)=>b.moment.localeCompare(a.moment))
}
// 自动推荐仅使用共同输入且独立采集的首次汇总。某一侧补测后的“最佳成绩”不能充当基线。
export function firstComplete(history,id,options){
 const current=history.batches.find(r=>r.id===id)
 if(!current)return ''
 return completeReports(history,options.filter(item=>item.moment<current.moment))[0]?.id||''
}

export function completeReports(history,options){
 if(history.truncated)return []
 const byId=new Map(history.batches.map(b=>[b.id,b]))
 const attempts=new Map()
 for(const a of history.attempts){
  if(!attempts.has(a.job))attempts.set(a.job,[])
  attempts.get(a.job).push(a)
 }
 const ok=[]
 for(const item of options){
  if(!['COMPLETED','PARTIAL'].includes(item.status)||item.basis)continue
  const chain=new Set(related(history.batches,item.id).map(b=>b.id))
  const seen=new Set(),jobs=new Set()
  let step=item,valid=true
  while(step&&valid){
   if(!chain.has(step.id)||jobs.has(step.id)){valid=false;break}
   jobs.add(step.id)
   for(const a of attempts.get(step.id)||[]){
    const k=JSON.stringify([a.sample,a.round,a.slot])
    if(seen.has(k)||item.targets[a.slot.charCodeAt(0)-65]!==a.target){valid=false;break}
    seen.add(k)
   }
   if(step.parent&&!byId.has(step.parent))valid=false
   step=byId.get(step.parent)
  }
  if(valid&&seen.size===item.questions*item.rounds*item.targets.length)ok.push(item)
 }
 return ok.sort((a,b)=>b.moment.localeCompare(a.moment))
}
const change=(a,b)=>{
 if(!a?.run||!b?.run)return '无配对'
 if(!recorded(b.run))return '未覆盖'
 if(b.run.id===a.run.id||b.reused||b.official?.reused)return '沿用旧结果'
 if(a.failed)return b.failed?'仍执行失败':'执行恢复，行为待核'
 if(b.failed)return '新增执行失败'
 if(!a.known||!b.known)return '待核'
 if(a.early)return b.early?'仍抢答':['TIMELY','PASS'].includes(b.v)?'抢答转按时':'另有异常'
 if(b.early)return '新增抢答'
 return '其他同题'
}
export function assess(base,now,side='a'){
 const job=now.job,p=base.job
 if(!p.plan.routeHash||p.plan.routeHash!==job.plan.routeHash||!p.plan.rules||p.plan.rules!==job.plan.rules||job.mode!==p.mode||job.scope!==p.scope)
  throw Error('线路或判据不一致，无法配对')
 const s=side==='b'?1:0,peer=s?0:1
 const extract=(v,i)=>[...new Set(v.calls.filter(c=>c.k===(i?'b':'a')).map(c=>c.run?.target).filter(Boolean))]
 const exact=(v,w,i)=>{const a=extract(v,i),b=extract(w,i);return a.length===1&&b.length===1&&a[0]===b[0]}
 const unique=v=>new Map(v.rows.map(r=>[key(r.row),r]))
 const current=unique(now),prev=unique(base)
 if(prev.size!==base.rows.length||current.size!==now.rows.length)throw Error('存在重复的同题同遍记录，需先核实输入')
 const set=new Set([...prev.keys(),...current.keys()])
 const rows=[...set].map(id=>{
  const from=prev.get(id)?.cells[s],to=current.get(id)?.cells[s]
  const both=from&&to
  const status=change(from,to)
  const fresh=both&&recorded(to.run)&&from.run?.id!==to.run.id&&!to.reused&&!to.official?.reused
  const valid=!!(fresh&&from.known&&to.known)
  const pairs=[]
  if(valid)for(const old of from.turns){
   const next=to.turns.find(b=>b.turn===old.turn)
   if(!next||!validOutcome(old.h?.outcome)||!validOutcome(next.h?.outcome)||old.h.rubricVersion!==next.h.rubricVersion)continue
   const a=delayOf(old,'usefulMs'),b=delayOf(next,'usefulMs')
   if(a!=null&&b!=null)pairs.push({a,b,turn:old.turn})
  }
  return {from,to,status,fresh,valid,pairs}
 })
 const issues=rows.filter(r=>r.from?.early)
 const covered=issues.filter(r=>r.fresh),judged=covered.filter(r=>r.valid),fixed=judged.filter(r=>r.status==='抢答转按时')
 const changed=extract(base,s).length===1&&extract(now,s).length===1&&!exact(base,now,s)
 const controlled=!job.paired&&!p.paired||job.paired&&p.paired&&exact(base,now,peer)
 const blocks=[]
 if(!['COMPLETED','PARTIAL'].includes(job.status))blocks.push('候选批次尚未完成')
 if(!['COMPLETED','PARTIAL'].includes(p.status))blocks.push('基线尚未完成')
 if(job.plan.basis||p.plan.basis)blocks.push('有历史基线引用')
 if(job.plan.targets.length>2||p.plan.targets.length>2)blocks.push('多版本任务只展示所选两列')
 if(!changed)blocks.push('所选目标没有更换版本')
 if(!controlled)blocks.push('对照版本也已改变')
 if(rows.some(r=>r.from?.official?.reused)&&!base.firstPass)blocks.push('所选基线包含尚未核实的引用')
 if(issues.length>covered.length)blocks.push('原抢答题没有全部新采')
 if(rows.some(r=>!r.from||!r.to||!r.fresh))blocks.push('存在缺测或引用')
 if(rows.some(r=>r.from?.failed||r.to?.failed))blocks.push('存在执行失败')
 if(rows.some(r=>!r.valid))blocks.push('部分时序证据不足')
 const pairs=rows.flatMap(r=>r.pairs)
 const timing={n:pairs.length,before:quant(pairs.map(p=>p.a),.95),after:quant(pairs.map(p=>p.b),.95)}
 return {base,now,side,rows,issues,covered,judged,fixed,newly:rows.filter(r=>r.status==='新增抢答'),changed,controlled,
   blocks,timing,rate:blocks.length||!issues.length?null:Math.round(100*fixed.length/issues.length)}
}

export function calibration(turns){
 const target=turns.filter(t=>t.needsAnswer)
 const judged=target.filter(t=>t.m&&!t.m.guarded)
 // 仅用同一模型版本、同一录音分析、相同要点修订的独立复听。未盲听或不确定的结果不进入混淆矩阵。
 const list=judged.filter(t=>t.h&&t.h.sampleGroup!=='MANUAL'&&t.human.judge===t.judge.id&&
  t.human.source===t.call.current.id&&t.h.outcome!=='UNKNOWN'&&t.m.outcome!=='UNKNOWN')
 const matrix={hit:[],falseAlarm:[],miss:[],clean:[]}
 const versions=new Set(list.map(t=>t.judge.judge))
 for(const t of list){
  const flagged=!validOutcome(t.m.outcome),bad=!validOutcome(t.h.outcome)
  matrix[flagged?(bad?'hit':'falseAlarm'):(bad?'miss':'clean')].push(t)
 }
 const risk=list.filter(t=>t.h.sampleGroup==='RISK'),control=list.filter(t=>t.h.sampleGroup==='CONTROL')
 const reviewed=new Map()
 for(const t of target){
  if(!reviewed.has(t.call.run.id))reviewed.set(t.call.run.id,[])
  reviewed.get(t.call.run.id).push(t)
 }
 const measured=[...reviewed.values()].filter(turns=>turns.every(t=>t.h?.seconds>0))
  .map(turns=>({call:turns[0].call,seconds:turns.reduce((total,t)=>total+t.h.seconds,0)}))
 return {matrix,list,judged,risk,control,versions,measured,minutes:measured.length>=10?Math.round(measured.reduce((q,t)=>q+t.seconds,0)/measured.length*100/60):null}
}

export function pools(turns){
 const free=turns.filter(t=>t.needsAnswer&&t.m&&!t.m.guarded&&!t.last&&t.m.outcome!=='UNKNOWN')
 return {RISK:free.filter(t=>!validOutcome(t.m.outcome)),CONTROL:free.filter(t=>validOutcome(t.m.outcome))}
}
export function drawOne(turns){
 const choices=pools(turns)
 const sets=Object.entries(choices).filter(([_,items])=>items.length)
 if(!sets.length)throw Error('暂无适合盲抽的已判轮次。')
 const [group,items]=sets[Math.floor(Math.random()*sets.length)]
 return [group,items[Math.floor(Math.random()*items.length)]]
}
export function confusion(list,key){
 const all={hit:[],falseAlarm:[],miss:[],clean:[]}
 for(const t of list){
  const a=t.m.ratings[key],b=t.h.ratings[key]
  if(!['YES','NO'].includes(a)||!['YES','NO'].includes(b))continue
  all[a==='NO'?(b==='NO'?'hit':'falseAlarm'):(b==='NO'?'miss':'clean')].push(t)
 }
 return all
}

// 同一份人工复核只影响“内容”列。模型、单次规则重算及同版补跑不能独立确认问题修复。
export function transitions(report){
 const list=[]
 for(const row of report.rows){
  const {from:a,to:b,fresh}=row
  const mark=(name,before,after,turn)=>{
   if(before!==true&&after!==true)return
   let state='待核'
   if(!fresh)state=row.status==='沿用旧结果'?'引用旧记录':'未覆盖'
   else if(before!=null&&after!=null){
    if(!before&&after)state='新发现'
    else if(before&&after)state='仍存在'
    else state=!report.changed?'同版重试恢复':!report.controlled?'两路均变，暂不归因':'本题已恢复'
   }
   list.push({row,name,state,turn})
  }
  const execution=c=>recorded(c?.run)?c.failed:null
  mark('执行失败',execution(a),execution(b))
  const bad=(c,f)=>c?.known?f(c):null
  mark('提前出声',bad(a,c=>c.early),bad(b,c=>c.early))
  const late=c=>['LATE','SILENT'].includes(c.v)
  mark('迟答或无声',bad(a,late),bad(b,late))
  const turns=new Set([...(a?.turns||[]),...(b?.turns||[])].map(t=>t.turn))
  for(const n of turns){
   const prev=a?.turns.find(t=>t.turn===n)?.h,next=b?.turns.find(t=>t.turn===n)?.h
   const same=prev&&next&&prev.rubricVersion===next.rubricVersion
   for(const [key,name]of [['intent','意图'],['subject','对象'],['conditions','条件'],['correction','改口'],['context','前文'],['coverage','完整回应'],['grounding','事实或承诺'],['clarification','澄清']]){
    const read=v=>['YES','NO'].includes(v?.ratings[key])?v.ratings[key]==='NO':null
    const old=read(prev),current=read(next)
    mark(name,old,same||old!==true?current:null,n)
   }
   const cut=v=>['COMPLETE','CUT'].includes(v?.playback)?v.playback==='CUT':null
   mark('实播截尾',cut(prev),cut(next),n)
  }
 }
 return list
}
