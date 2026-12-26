import {api,app} from '../../ui.js'
import {parts,group,classify,unique} from '../answers/data.js'
import {inspect,totals} from './outcomes.js'

// 与复核页共用证据摘要和人工判断，列表只取覆盖的标注题，不下载音频。
export async function readInsights(report,alive,progress){
 const {candidate}=report
 const labeled=new Set(app.samples.filter(s=>s.fromLabel).map(s=>s.id))
 const rows=report.rows.filter(row=>labeled.has(row.sample))
 const ids=[...new Set(rows.flatMap(row=>[row.a?.id,row.b?.id]).filter(Boolean))]
 const slices=await parts(ids,24,(chunk,i)=>{
  progress(i,ids.length)
  return api('answers/overview',chunk)
 },alive)
 if(!alive())return
 const pairs=group({rows,names:report.names},candidate,slices.flatMap(s=>s.scans))
 const calls=unique(pairs.flatMap(p=>p.versions))
 const notes=Object.create(null),tasks=new Map(),reviews=new Map()
 // 后端已按本次原声摘要筛过。每路按新到旧排列，沿用复核页的双模型选择规则。
 for(const slice of slices){
  Object.assign(notes,slice.notes)
  for(const t of slice.tasks){
   if(!tasks.has(t.run))tasks.set(t.run,[])
   tasks.get(t.run).push({state:'DONE',model:t.model,judge:t.judge,result:{advice:{status:t.advice}}})
  }
  for(const r of slice.reviews)if(!reviews.has(r.id))reviews.set(r.id,r)
 }
 for(const p of pairs)for(const v of p.versions){
  classify(v,tasks.get(v.id)||[])
  v.human=reviews.get(v.id)
 }
 const required=calls.filter(v=>v.scan.required)
 const complete=required.length>0&&required.every(v=>notes[v.id]&&v.scan.evidence&&v.take.status==='DONE')
 const byKey=new Map(pairs.map(p=>[p.sample+'/'+p.round,p]))
 const version=index=>{
  const entries=report.rows.map(row=>{
   const pair=byKey.get(row.sample+'/'+row.round)
   return pair?inspect(pair,index):{}
  })
  return {entries,stats:totals(entries)}
 }
 const human=version(null)
 const assisted=complete?version(notes):null
 return {human,assisted,hasHuman:required.some(v=>v.human),partial:!complete&&Object.keys(notes).length>0}
}
