import {loadDraft,replacementNote,watchDraft} from '../planning/handoff.js'
import {esc,button,chip,options,millis,outcomes,dialog,modal,link,api,go,$,app,busy} from '../ui.js'

export const letters='ABCDE'
export const reasons={
 '':'全部变化',退步:'退步',修复:'修复',缺测:'缺测',待核:'待核',仍失败:'仍失败',保持:'保持',口径不同:'口径不同',
 text:'文字命中变化',manual:'听评异常或未决',unjudged:'无回答证据',late:'首声变慢',failed:'执行失败',overlap:'打断与附和异常'
}
const flagged=c=>c?.severe||c?.review?.pending||c?.review?.rejected||c?.review?.severe||['ISSUE','UNSURE'].includes(c?.review?.quick)
const comparable=(a,b)=>a!=null&&b!=null&&a>=0&&b>=0
const slower=(a,b)=>b?.waits?.some((w,k)=>comparable(a?.waits?.[k],w)&&w>a.waits[k])
export function issue(row,index,key){
 const a=row.calls[0],b=row.calls[index]
 switch(key){
  case '':return true
  case 'text':return a?.hit!=null&&b?.hit!=null&&b.hit!==a.hit
  case 'manual':return flagged(b)
  case 'late':return slower(a,b)
  case 'unjudged':return b?.status==='DONE'&&b.hit==null&&b.mode!=='HOLD'
  case 'overlap':return ['MISSED','MISSTOP','NO_OVERLAP'].includes(b?.verdict)
  case 'failed':return b?.status==='FAILED'
  default:return row.changes[index]===key
 }
}

export function matchesIssue(row,index,key){
 if(index)return issue(row,index,key)
 if(key==='manual'&&flagged(row.calls[0]))return true
 return row.calls.some((_,i)=>i>0&&issue(row,i,key))
}

export function note(c){
 if(!c)return '没有此题次'
 const vote=c.review
 if(c.status==='FAILED')return '执行失败'
 if(c.status==='CANCELLED')return '已取消'
 if(c.severe)return '严重错误'
 if(vote?.adjudicatedFail)return '裁决不通过'
 if(vote?.rejected)return '人工否决'
 if(vote?.disputed)return '听评有分歧'
 if(vote?.pending||flagged(c))return '复听待核'
 if(c.verdict==='V8')return '旧版口径'
 if(c.verdict==='TIMELY')return '仅有时序证据'
 return outcomes[c.verdict]||'待核对'
}

export function focusPanel(report){
 const candidate=report.columns.slice(1)
 const tags=report.compatible||report.demo?['退步','修复','failed','manual','unjudged','late','overlap','缺测']:['text','缺测','late','manual']
 const cards=candidate.map((c,k)=>{
  const i=k+1
  const delta=c.p95==null||report.columns[0].p95==null?null:c.p95-report.columns[0].p95
  const text=delta==null?'无共同首声':delta===0?'首声 P95 持平':'首声 P95 '+(delta>0?'慢 ':'快 ')+millis(Math.abs(delta))
  const links=tags.map(tag=>{
   const n=report.rows.filter(row=>issue(row,i,tag)).length
   return n?button('isolate:'+i+'-'+tag,reasons[tag]+' '+n,null,'findingLink'):''
  }).join('')
  const label=c.decision.endsWith('通过')&&c.decision!=='不通过'?'green':c.decision==='不通过'?'red':c.decision==='待验证'?'amber':'blue'
  return `<article class="candidate"><div class="spread"><b>${letters[i]} · ${esc(c.system)}</b>${chip(c.decision,label)}</div>
   <p>${c.judged?'文字命中 '+c.hit+' / '+c.judged:'无可判文字'}　${text}</p>
   <div class="buttons">${links||'<span class="small">没有匹配的变化或异常</span>'}</div></article>`
 }).join('')
 return `<section class="candidateList" aria-label="候选表现">${cards}</section>`
}

export function focusControls(report,slot,filter,needle){
 const values={'0':'全部候选'}
 report.columns.slice(1).forEach((c,i)=>{values[i+1]=letters[i+1]+' · '+c.system})
 return `<section class="panel" id="rowPanel"><div class="pad">
 <div class="spread"><h2>逐题检查</h2><b id="rowCount"></b></div>
 <div class="buttons gap"><select id="candidateFilter" aria-label="检查版本">${options(values,String(slot))}</select>
 <select id="changeFilter" aria-label="变化筛选">${options(reasons,filter)}</select>
 <input id="rowSearch" type="search" value="${esc(needle)}" aria-label="筛选题目" placeholder="题名、题组或原题号">
 ${button('clearMatrix','清空筛选',null,'text')}</div>
 <div class="buttons">${report.demo?
  link('report/'+report.columns[0].line.job,'查看原示例','back')+link('library/import','用自己的录音评测','upload'):
  button('matrixSet','保存筛选为回归集','sets')+button('matrixRun','用原题新建评测','add')+
  (report.columns.some(c=>c.scope==='FIXED')?button('retryFocus','只复测当前候选','repeat','primary'):'')}</div>
 <p class="small" id="retryContext"></p></div><div id="matrixRows"></div></section>`
}

export async function retrySelected(column,rows,fresh){
 const line=column.line
 const runs=rows.map(row=>row.calls[column.index])
 if(!runs.length||runs.some(r=>!r?.id||!r.sample||!['DONE','FAILED'].includes(r.status)))
  throw new Error('当前筛选包含缺测或未执行的通话，请到原任务按项补跑。')
 const rev=app.revision,current=watchDraft()
 const job=await api('jobs/'+line.job+(line.slot==='A'?'':'?candidate='+line.slot))
 if(rev!==app.revision||!current()||!fresh())return
 if(!['COMPLETED','PARTIAL'].includes(job.status))throw new Error('原任务不完整，请先从原报告补跑。')
 const samples=[...new Set(runs.map(r=>r.sample))]
 const ids=[...new Set(runs.map(r=>r.id))]
 if(ids.length!==rows.length)throw new Error('有重复通话，无法按原题次复测。')
 dialog('只复测筛选的题次',`<p>以 ${esc(column.system)} 为基线，保留 ${samples.length} 题的 ${ids.length} 个指定题次。下一步选择新版本并预检。</p>
 <div class="scrollRows">${rows.map(r=>`<p>第 ${r.round} 遍 · ${esc(r.title)}</p>`).join('')}</div>
 <p class="small">不会自动发送录音或沿用上次授权。${esc(replacementNote())}</p>
 <div class="buttons end">${button('close','取消')}<button class="primary" id="useFocus">去选新版本</button></div>`)
 $('#useFocus').onclick=e=>busy(e.currentTarget,()=>{
  if(!current()||!fresh())throw new Error('报告已更新，请重新选择')
  loadDraft({title:job.title.slice(0,122)+' · 指定题次复测',mode:job.mode,repeats:job.plan.repeats,samples,
   basis:line.job,basisSlot:line.slot,selection:{job:line.job,runs:ids}},'对比页 · 指定题次')
  modal.close();go('new')
 })
}
