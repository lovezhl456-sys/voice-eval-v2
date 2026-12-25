import {esc} from '../ui.js'
import {download,saveBlob} from '../shared/export.js'
import {plot,metrics} from './chart.js'
import {recognitionOnly} from '../shared/asr-metrics.js'

// 单独构造可分享字段。系统名、来源编号、版本名、题名、转写、评语和链接均不导出。
const columns={planned:'所选题次',outside:'未纳入题次',completed:'完成',failed:'执行失败',missing:'缺测',judged:'本版可判',hit:'本版命中',unjudged:'不可判',
 commonTexts:'共同可判',commonHit:'共同命中',commonTurns:'共同有效话轮',p50:'首声P50毫秒',p95:'首声P95毫秒',
 early:'抢答',silent:'无回应',holds:'预期静默',inputs:'独立输入',passed:'独立达标',timely:'时序达标',timingPlanned:'时序范围',unknown:'待核',
 asrPlanned:'识别题次',asrScored:'识别可判',asrHits:'识别命中',asrEdits:'本版字符编辑数',asrChars:'本版参考字数',
 commonAsr:'共同可判识别题次',commonEdits:'共同题编辑数',commonChars:'共同题参考字数',
 barge:'有效打断',stops:'打断成功',feedback:'有效附和',mistakes:'附和误停',noOverlap:'没有重叠',rejected:'人工否决',
 severe:'严重错误',charged:'费用已上报',billable:'新执行',reused:'复用',cost:'实报美元'}
const pairColumns={compared:'可判题次',regressed:'退步',fixed:'修复',hitDelta:'命中数变化',texts:'文字分母',p95Delta:'P95增量毫秒',turns:'首声分母'}
const stats=c=>[...Object.keys(columns).map(k=>c.metrics[k]),...['versus','previous'].flatMap(axis=>Object.keys(pairColumns).map(k=>c[axis]?.[k]))]
const headers=[...Object.values(columns),...['基线','上一条'].flatMap(axis=>Object.values(pairColumns).map(k=>axis+'·'+k))]
const section=r=>(r.scope==='V8'?'历史配置 · 仅观察':'固定评测 · 使用当前听评')+' · '+(r.axis==='TIME'?'时间顺序':'自定版本顺序')+
 (r.commonOnly?' · 探索性共同子集':' · 相同题次分段')+(r.suite?' · 已筛选题组':'')
const scope=s=>s.points[0]?.point.scope==='V8'?'归档文字':s.points[0]?.point.gate.assessment==='TIMING'?'仅时序':
 s.points.every(x=>recognitionOnly(x.metrics))?'原话识别':'内容与时序'
const note='共同文字按整段均可判的题次统计。首声按整段共同且非负的话轮重新取分位数。两版差值各用该对的交集。独立输入按最差遍次。费用仅计新执行且已上报的通话。空白或横线代表没有证据。'
const skipped=r=>r.excluded.map((e,i)=>['排除 '+(i+1),e.point.status,e.point.count,e.reason])
const table=(head,list)=>`<div class="scroll"><table><thead><tr>${head.map(t=>'<th>'+esc(t)+'</th>').join('')}</tr></thead><tbody>
 ${list.map(row=>'<tr>'+row.map(d=>'<td>'+esc(d??'—')+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
export function csv(result){
 const data=[['范围','分段','口径','记录','运行状态','题次序号','遍次','相邻状态','相对基线','执行状态','文字命中','首声毫秒（按话轮）','需复听','严重错误','排除或提醒',...headers]]
 result.segments.forEach((s,k)=>s.points.forEach((c,i)=>{
  const prefix=[section(result),k+1,scope(s),i+1,c.point.status]
  data.push([...prefix,'汇总','','','','','','','','',[s.warning,...(c.metrics.alerts||[])].filter(Boolean).join('、'),...stats(c)])
  s.rows.forEach((r,n)=>{
   const v=r.cells[i]
   data.push([...prefix,n+1,r.round,v.state,v.change,v.status,v.hit==null?'':+v.hit,
    v.waits.map(x=>x??'—').join(' / '),result.scope==='V8'?'':+v.review,result.scope==='V8'?'':+v.severe,'',...headers.map(()=>'')])
  })
 }))
 for(const [id,status,n,why] of skipped(result))data.push([section(result),'','',id,status,'','','','','','','','','',why,n,...headers.slice(1).map(()=>'')])
 download('版本趋势与题次',data,true)
}
const css=`:root{color-scheme:light dark}body{font:15px/1.65 system-ui;max-width:1100px;margin:36px auto;padding:0 24px;color:#16352d;background:white}
 .scroll,.trPlot{overflow:auto}svg{display:block;min-width:100%}.trPlot text{font-size:12px;fill:currentColor}
 .trPoint text{stroke:Canvas;stroke-width:3px;paint-order:stroke} .trGrid{stroke:#93a59e;opacity:.35}.trPoint rect{fill:none}.trLine,.trPoint circle{stroke:#167e67;stroke-width:2;fill:#179576}.trPoint.err circle{fill:#dc693f}
 table{border-collapse:collapse}th,td{white-space:nowrap;text-align:left;padding:8px;border-bottom:1px solid #82948866}th{background:#94b6ad24}
 h2{margin-top:40px}@media(prefers-color-scheme:dark){body{background:#15211f;color:#def3eb}.trLine,.trPoint circle{stroke:#8fcdb6}}
 @media print{.scroll{overflow:visible}body{font-size:11px}td,th{padding:3px}.trPlot svg{width:100%}}`
export function html(result,metric){
 const report=result.segments.map((s,k)=>{
  const blocks=[]
  for(let start=0;start<headers.length;start+=7)blocks.push(table(['记录',...headers.slice(start,start+7)],
   s.points.map((c,i)=>[i+1,...stats(c).slice(start,start+7)])))
  const ref=s.points.findIndex(c=>c.point.line.job===s.reference?.line.job&&c.point.line.slot===s.reference.line.slot)
  return `<section><h2>第 ${k+1} 段 · ${scope(s)} · ${esc(metrics[metric][0])}</h2>
  <p>${esc(s.reason)}　${esc(s.warning)}　固定参照为${ref===-1?'段外记录':'记录 '+(ref+1)}。${s.commonTexts} / ${s.planned} 题次共同可判，${s.commonTurns} 个共同有效话轮。</p>
  ${plot(s,metric,-1,true)}
  ${table(['记录','运行状态','原计划题次','本段未纳入','异常题次','提醒'],s.points.map((c,i)=>[i+1,c.point.status,c.point.count,c.point.count-s.planned,c.anomalies,(c.metrics.alerts||[]).join('、')]))}
  ${blocks.join('')}</section>`
 }).join('')
 const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
 <title>版本趋势分析</title><style>${css}</style><h1>版本趋势分析</h1><p>${section(result)} · ${result.selected} 条记录</p><p>${note}${metrics[metric][4]}</p>${report}
 <h2>排除记录 · ${result.excluded.length}</h2>${result.excluded.length?table(['顺序','执行状态','题次','原因'],skipped(result)):'<p>本次选择中没有排除记录。</p>'}
 <p>记录序号和题次序号仅在各段内有效。此表为观察记录，正式验收请查看已确认的快照。</p></html>`
 saveBlob('版本趋势分析.html',new Blob([page],{type:'text/html;charset=utf-8'}))
}
