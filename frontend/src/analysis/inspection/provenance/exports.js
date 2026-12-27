import {download} from '../../../shared/export.js'
import {origin,viaReport} from './navigation.js'

// 另设本机核对文件，原脱敏报告继续省略私有投递和输入标识。
export function reportProof(report,rows,filter,reading){
 const p=report.plan,columns=report.scopeAnalysis?.columns
 const items=rows.map(row=>({
  number:row.i+1,round:row.round,fingerprint:row.fingerprint,original:row.change,
  calls:(report.paired?[row.a,row.b]:[row.a]).map((run,i)=>{
   const decision=columns?.[i]?.items?.[row.i]
   return {column:i?report.candidate:'A',originSlot:run?.slot,target:run?.target,version:report.names?.[run?.target],
     run:run?.id,status:run?.status||'MISSING',verdict:run?.result?.verdict,reused:decision?.reused,
     behavior:decision?.change,reason:decision?.reason}
  })
 }))
 download('原报告本机核对',{origin:origin(),job:report.id,candidate:report.candidate,rules:p.rules,plan:p.signature,
  unit:'题次',route:p.routeHash,paired:report.paired,columns:report.paired?['A',report.candidate]:['A'],
  originalRows:report.rows.length,filteredRows:rows.length,filter,reading,items})
}

export function matrixProof(result,selected,candidate,saved,filter,localSearch){
 const include=(_,i)=>!candidate||!i||i===candidate
 const rows=new Set(selected)
 const columns=result.columns.map((v,i)=>({column:'ABCDE'[i],job:v.line?.job,slot:v.line?.slot,version:v.system,
  rules:v.rule,route:v.route,inputs:v.inputs,decision:v.decision})).filter(include)
 const items=result.rows.flatMap((r,n)=>!rows.has(r)?[]:[{number:n+1,round:r.round,
  calls:r.calls.map((v,i)=>{
   const entry=result.scopeAnalysis?.columns?.[i]?.items?.[n]
   return {column:'ABCDE'[i],run:v?.id,fingerprint:v?.fingerprint,round:v?.round,reused:entry?.reused??v?.reused,
    status:v?.status||'MISSING',verdict:v?.verdict,original:r.changes?.[i],behavior:entry?.change,reason:entry?.reason}
  }).filter(include)}])
 download('对比本机核对',{origin:origin(),revision:result.revision,stored:!!saved,scope:'明细按筛选，结论及门槛按完整报告',
  unit:'题次',report:viaReport(),filter,localSearch,selectedColumn:candidate?'ABCDE'[candidate]:'全部',
  totalRows:result.rows.length,filteredRows:selected.length,gate:result.gate,columns,items})
}
