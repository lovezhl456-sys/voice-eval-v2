import {api,app,esc,link} from '../ui.js'

export const recheck=(id,slot)=>api('regression-recheck/'+encodeURIComponent(id)+'?candidate='+slot).then(rows=>rows[0])
export function recheckNote(data,report=false){
 const item=data.request.lines[1]
 const note=data.request.range==='FOLLOWUP'?'另引用原基线。':'基线与候选均取自补跑后的任务。'
 const action=report?link('compare/recheck-'+item.job+'-'+item.slot,'按原回归门槛对比','jobs','text'):
  link('report/'+item.job+'/all?vs='+item.slot,'返回补跑任务','back','text')
 return `<section id="regRecheck" class="panel pad">
  <div class="spread"><b>本次任务补跑 ${data.added} 通，沿用 ${data.reused} 通</b>
   <div class="buttons">${link('regression/run/'+data.run+'~'+data.version,'原回归报告 r'+data.version,null,'text')}${action}</div></div>
  <p class="small">${esc(note)}${report?'查看补齐后的结果会重新读取当前听评。':'初始门槛来自原回归计划，修改设置后按新条件计算。'}跨批结果单独查看，保留原回归报告。</p>
 </section>`
}

export async function recheckForReport(r){
 if(!app.admin||!r.plan.selection?.job||r.plan.selection.job===r.plan.basis||
  !['COMPLETED','PARTIAL'].includes(r.status))return ''
 try{
  const data=await recheck(r.id,r.candidate)
  return data?recheckNote(data,true):link('report/'+r.plan.selection.job,'查看补跑前的任务','back','text')
 }catch{
  return '<p class="small">暂时无法核对补跑前的回归门槛，请刷新重试。</p>'
 }
}
