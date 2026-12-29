import {api,app} from '../../ui.js'
import {analyze,recorded,key} from './data.js'
import {firstReport} from './provenance/retry.js'
import {reference} from './verification.js'

const historyFor=id=>api('inspections/history?job='+encodeURIComponent(id||''))
const jobFor=async(id,vs,first=false)=>{
 const job=await api('jobs/'+encodeURIComponent(id)+'?candidate='+encodeURIComponent(vs)+'&inspection='+(first?'first':'current'))
 if(job.id!==id||job.paired&&job.candidate!==vs)throw Error('批次或对照列与请求不一致，请重新选择。')
 return job
}
const codes=job=>job.rows.flatMap(r=>[r.a,r.b]).filter(x=>recorded(x)&&x.id).map(x=>x.id)
const read=async(ids,measure,context,alive)=>{
 const fresh=[...new Set(ids)],max=measure?16:100
 async function next(){
  while(fresh.length&&alive()){
   const part=fresh.splice(0,max)
   const states=await api('inspections/read',{ids:part,measure,detail:false})
   if(states.length!==part.length||states.some((e,i)=>e.run!==part[i]))throw Error('读取到的通话范围不一致，请刷新')
   if(!alive())return
   for(const row of states){
    const old=context.get(row.run)
    if(!measure&&!row.scan&&row.eligible&&old?.stamp===row.stamp)row.scan=old.scan
    context.set(row.run,row)
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(3,Math.ceil(fresh.length/max))},next))
}

export async function loadView(ctx,id,vs,chosen){
 const [history,requested]=await Promise.all([historyFor(id),id?jobFor(id,vs):null])
 if(!history.batches.length&&!requested||!ctx.alive())return
 const job=requested||await jobFor(history.batches[0].id,vs)
 if(job.scope!=='FIXED'||!job.rows.length)throw Error('评测分析只支持已有用例的固定题集。')
 let context=new Map()
 const early=analyze(job,context,app.samples,history)
 if(ctx.alive())ctx.showReport?.(early)
 const baseline=async()=>{
  const ref=await reference(early,chosen,historyFor)
  if(!ref.id||!ctx.alive())return
  const base=await jobFor(ref.id,vs)
  if(!ctx.alive())return
  if(base.plan.rules!==job.plan.rules||base.plan.routeHash!==job.plan.routeHash||base.mode!==job.mode||
     base.paired!==job.paired||base.rows.length!==job.rows.length||base.rows.some((r,i)=>key(r)!==key(job.rows[i])))
   throw Error('实际投递的题目指纹、顺序、遍次、线路或判据不一致。')
  const prior=new Map()
  // 历史批次仅回读已有证据，不自动重做历史分析。
  await read(codes(base),false,prior,ctx.alive)
  return {...analyze(base,prior,app.samples,ref.history),firstPass:ref.firstPass}
 }
 const initial=firstReport(early,jobFor,app.samples).catch(e=>{ctx.retryNote='首轮汇总暂不可核对。'+e.message})
 const old=baseline().catch(e=>{ctx.referenceNote='基线暂不可比较。'+e.message})
 await read(codes(job),true,context,ctx.alive)
 ctx.prior=await old
 ctx.first=await initial
 if(!ctx.alive())return
 ctx.view=analyze(job,context,app.samples,history)
 let queue=Promise.resolve()
 ctx.reload=(calls,force,canCommit,kind)=>{
  const refresh=async()=>{
   const ids=calls.map(c=>c.run?.id).filter(Boolean)
   const previous=ctx.prior
   const set=new Set(ids)
   // 同题要点的修订同时影响其他遍次和基线。一个底层录音只请求一次。
   if(force&&kind!=='opinion'){
    const samples=new Set(calls.map(c=>c.item.row.sample))
    for(const v of [ctx.view,previous])if(v)for(const c of v.calls)
     if(c.done&&samples.has(c.item.row.sample))set.add(c.run.id)
   }
   // 读取中的数据不与在看的清单混用。中途打开录音、编辑或切页时暂缓整次更新。
   const next=new Map(context)
   await read([...set],force,next,ctx.alive)
   if(!ctx.alive()||!canCommit())return false
   context=next
   if(previous){
    for(const id of set)if(previous.context.has(id))previous.context.set(id,context.get(id))
    ctx.prior={...analyze(previous.job,previous.context,app.samples,previous.history),firstPass:previous.firstPass}
   }
   ctx.view=analyze(job,context,app.samples,history)
   return true
  }
  const work=queue.then(refresh)
  queue=work.catch(()=>{})
  return work
 }
}
