// 新报告带各自分母。旧快照只从既有题次识别用途，不能把缺失的字数当作零。
export function reportColumns(report){
 return report.columns.map((item,i)=>{
  if(item.asrPlanned!=null||item.scope==='V8')return item
  const n=report.rows.filter(row=>row.calls?.[i]?.metrics?.transcriptOnly===1).length
  return n?{...item,asrPlanned:n,timingPlanned:Math.max(0,item.planned-n)}:item
 })
}
export const recognitionOnly=c=>c.asrPlanned>0&&c.timingPlanned===0
export const timingCount=c=>c.timely==null||c.scope==='V8'||recognitionOnly(c)?'—':c.timely+' / '+(c.timingPlanned??c.planned)
export function errorRate(c,shared=false){
 const n=shared?c.commonEdits:c.asrEdits,d=shared?c.commonChars:c.asrChars
 return d&&n!=null?`${(100*n/d).toFixed(1)}%（${n} / ${d} 字）`:'—'
}
