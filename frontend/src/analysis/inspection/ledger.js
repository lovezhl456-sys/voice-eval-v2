import {esc,chip,link} from '../../ui.js'
import {btn,callBtn,status,timeLink,info,summary} from './format.js'
import {diagnosis} from './diagnosis.js'

const title=c=>'第 '+c.n+' 题 · '+c.side+' · 第 '+c.item.row.round+' 遍'
export function attemptList(f){
 return '<section class="panel ix-box">'+summary('同题每一次投递','按实际执行顺序列出。引用不重复计入，恢复的同版通话保留首次失败。')+
  '<div class="ix-table"><table><thead><tr><th>题次</th><th>首次</th><th>重试</th><th>处理结果</th></tr></thead><tbody>'+f.entries.slice().sort((a,b)=>b.retry.length-a.retry.length).map(e=>{
    const show=t=>t?link('trace/'+t.id,t.status==='DONE'?'完成':'失败','wave','text'):'—'
    return '<tr><td>'+title(e.cell)+'</td><td>'+show(e.first)+'</td><td>'+e.retry.map(show).join(' · ')+'</td><td>'+(!e.first?'本链无实测':e.restored?'同版恢复':e.latest.status==='FAILED'?e.retry.length?'重试后仍失败':'失败，未重试':'完成')+'</td></tr>'
  }).join('')+'</tbody></table></div></section>'
}
export function diagnosticList(v,filter=''){
 const list=v.calls.map(cell=>({cell,...diagnosis(cell)}))
 const stages=['全部',...new Set(list.flatMap(r=>r.notes.map(n=>n.stage)))]
 const found=list.filter(d=>d.notes.some(n=>!filter||n.stage===filter)).sort((a,b)=>Number(b.cell.failed)-Number(a.cell.failed)||Number(b.cell.early)-Number(a.cell.early)||b.notes.length-a.notes.length)
 const seen=list.filter(r=>r.hasGateway).length
 return '<section class="panel ix-box">'+summary('异常诊断','每通可有多个线索。原判、实测、上报和推断分别呈现。',btn('metric:all','全部记录','text','arrow'))+
 info('当前有 '+seen+' 通含网关上报点。未上报的阶段只能核对收发和波形，不能断言该阶段没有执行。')+
 '<div class="ix-under">'+stages.map(k=>{
  const name=k==='全部'?'':k
  return btn('stage:'+name,k+' '+list.filter(r=>r.notes.some(n=>!name||n.stage===name)).length,filter===name?'selected':'ghost')
 }).join('')+'</div></section>'+
 (found.map(({cell:c,notes})=>{
  const show=notes.filter(n=>!filter||n.stage===filter)
  return '<article class="panel ix-case" data-row-key="'+esc(c.run?.id||c.n+'-'+c.side)+'"><div class="spread"><div><b>'+title(c)+'</b>　'+status(c)+'</div><div class="buttons">'+callBtn(c,'听原声',c.turns.at(-1)?.turn)+timeLink(c,show[0].ms)+'</div></div>'+
   show.map(n=>'<div class="ix-why"><div>'+chip(n.stage,n.stage==='缺证'?'amber':'blue')+'<small>'+esc(n.confidence)+'</small></div><div><h3>'+esc(n.label)+'</h3><p>'+esc(n.why)+'</p><small>'+esc(n.check)+'</small></div>'+(n.ms!=null?timeLink(c,n.ms):'')+'</div>').join('')+'</article>'
 }).join('')||info('没有符合当前筛选的已记录异常。')+(filter?btn('stage:','清除阶段筛选','ghost'):''))
}
