import {esc,millis} from '../ui.js'
import {saveBlob,download} from '../shared/export.js'
import {letters,note,issue} from './findings.js'
import {errorRate,recognitionOnly,reportColumns,timingCount} from '../shared/asr-metrics.js'

// 从数值和枚举重新构造，避免复制页面 DOM、录音、提示词、个人意见和私有标识。
const ratio=(top,bottom)=>!bottom?'无数据':top+' / '+bottom+' （'+(100*top/bottom).toFixed(1)+'%）'
const evidence=c=>[...c.blocks,...c.pending].map(esc).join('、')||'本次条件均满足'
const cell=(v,fn)=>v==null?'—':fn(v)
function valueTable(columns,metrics){
 const heading='<tr><th>指标</th>'+columns.map((_,i)=>'<th>版本 '+letters[i]+'</th>').join('')+'</tr>'
 const rows=metrics.map(([k,f])=>'<tr><th>'+k+'</th>'+columns.map(c=>'<td>'+esc(f(c))+'</td>').join('')+'</tr>').join('')
 return `<div class="wrap"><table><thead>${heading}</thead><tbody>${rows}</tbody></table></div>`
}
function card(c,i){
 const style=c.decision==='不通过'?'red':c.decision==='待验证'?'amber':''
 return `<article><div>候选 ${letters[i]}<b class="${style}">${esc(c.decision)}</b></div>
 <p>${evidence(c)}</p>
 <small>${c.scope==='V8'?'保留历史口径':'退步 '+c.regressed+' 项 · 修复 '+c.fixed+' 项'} · ${recognitionOnly(c)?'共同题字符错误率 '+errorRate(c,true):'首声 P95 '+millis(c.p95)}</small></article>`
}
function details(report){
 const table=[]
 report.rows.forEach((row,index)=>{
  for(let i=1;i<report.columns.length;i++){
   const a=row.calls[0],b=row.calls[i]
   const changed=row.changes[i]
   const manual=issue(row,i,'manual'),text=issue(row,i,'text')
   const status=text?(b.hit?'文字由未命中变为命中':'文字由命中变为未命中'):note(b)
   table.push(`<tr><td>${index+1}</td><td>${row.round}</td><td>${letters[i]}</td>
    <td>${esc(changed)}</td><td>${esc(status)}${text&&manual?' · '+esc(note(b)):''}</td>
    <td>${millis(a?.waits?.[0])} / ${millis(b?.waits?.[0])}</td></tr>`)
  }
 })
 if(!table.length)return '<p>没有需单列的题次变化或人工标记。</p>'
 return `<p>按原矩阵的序号与遍次定位。各候选与对照 A 逐一比较，列出全部题次。</p>
 <details open><summary>明细共 ${table.length} 行</summary><div class="wrap"><table>
 <thead><tr><th>题次序号</th><th>遍次</th><th>候选</th><th>变化</th><th>核对原因</th><th>首轮等待 A / 候选</th></tr></thead>
 <tbody>${table.join('')}</tbody></table></div></details>`
}
function exportHtml(report,saved){
 const c=reportColumns(report),g=report.gate,textOnly=c.every(recognitionOnly)
 const scope=g.assessment==='TIMING'?'仅测时序，未验收内容':textOnly?'原话识别':g.assessment==='CONTENT'?'内容与时序':'旧版统计规则'
 const method=!g.hearingPolicy?'历史快照未标明人工听评规则':g.hearingPolicy==='STRICT'?'人工否决阻断，未决待核':'只检查复听覆盖和严重错误'
 const context=report.demo?'离线示例，仅演示评测过程':!report.compatible?'采集规则、来源或线路不同，仅供观察':
  report.local?'局部复测，结论只适用于本次覆盖范围':report.suite?'单一题组，结论只适用于当前题组':'本次所选版本的完整比较范围'
 const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
 <title>语音评测 · 脱敏对比报告</title>
 <style>
 :root{--bg:#f5f7f7;--paper:#fff;--fg:#1b3331;--sub:#526761;--line:#d7e3df;--accent:#106a55;--red:#a33427;--amber:#8b5b19}
 *{box-sizing:border-box}body{background:var(--bg);color:var(--fg);font:15px/1.65 system-ui,sans-serif;margin:auto;max-width:1170px;padding:4vw;font-variant-numeric:tabular-nums}
 h1{font-size:clamp(24px,4vw,38px);line-height:1.3;margin:12px 0}h2{font-size:21px;margin-top:34px}
 header{border-top:4px solid var(--accent);padding-top:20px}small,p{color:var(--sub)}small{font-size:13px}
 article,table{background:var(--paper)}article{border:1px solid var(--line);border-radius:12px;padding:20px;break-inside:avoid}
 article div{display:flex;justify-content:space-between;font-weight:650}b{color:var(--accent)}.red{color:var(--red)}.amber{color:var(--amber)}
 section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px}
 .wrap{overflow:auto;margin-top:12px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line)}th{white-space:nowrap}
 thead{color:var(--accent)}summary{cursor:pointer}tr{break-inside:avoid}
 @media(prefers-color-scheme:dark){:root{--bg:#101817;--paper:#192321;--fg:#edf5f2;--sub:#abc1bb;--line:#364b45;--accent:#88dec0;--red:#ffaaa3;--amber:#f8d497}}
 @media print{body{padding:0;--bg:white;--paper:white;--fg:black;--sub:#333;--line:#ccc;--accent:#106a55;--red:#a33427;--amber:#865009}.wrap{overflow:visible}th,td{padding:5px;font-size:11px}}
 </style></head><body>
 <header><small>VOICE LAB　/　${saved==='automatic'?'自动回归报告':saved?'验收快照':'当前计算结果'}　/　导出于 ${esc(new Date().toLocaleString('zh-CN'))}</small>
 <h1>${report.rows.length} 个题次，${c.length} 个版本</h1>
 <b>${context}</b><p>以 A 为对照 · ${scope} · ${textOnly?'不计时序':report.commonTurns+' 个共同有效话轮'}</p>
 ${report.linked?`<p>原对照 ${report.baselineCount} 个题次，复测 ${report.followUpCount} 个，未覆盖 ${report.excluded} 个。</p>`:''}</header>
 <section>${c.slice(1).map((v,i)=>card(v,i+1)).join('')}</section>
 <h2>证据与分母</h2>${valueTable(c,[
 ['完成 / 计划',x=>ratio(x.completed,x.planned)],['失败 / 缺测',x=>x.failed+' / '+x.missing],
 ['文字命中 / 可判',x=>ratio(x.hit,x.judged)],
 ...(c.some(x=>x.asrPlanned)?[['可判识别题 / 计划',x=>x.asrScored==null?'—':ratio(x.asrScored,x.asrPlanned)],
  ['本版字符错误率',x=>errorRate(x)],['共同题字符错误率',x=>errorRate(x,true)]]:[]),
 ['每遍达标 / 独立输入',x=>x.scope==='V8'?'—':ratio(x.worstPass,x.inputs)],
 ...(textOnly?[]:[['时序达标 / 时序题',timingCount],['共同首声 P95',x=>millis(x.p95)]]),
 ['复听 / 严重错误',x=>x.scope==='V8'?'—':x.reviewed+' / '+x.severe],
 ['待核 / 快速复听待核',x=>x.scope==='V8'||x.quickPending==null?'—':x.unknown+' / '+x.quickPending],
 ['人工否决 / 未决',x=>x.reviewFailed==null||x.scope==='V8'?'—':x.reviewFailed+' / '+x.unresolved],
 ['复用 / 新执行计划',x=>x.scope==='V8'?'—':x.reused+' / '+(x.planned-x.reused)],
 ['已上报费用 USD',x=>cell(x.cost,v=>v.toFixed(4))],['费用证据覆盖',x=>ratio(x.charged,x.planned-x.reused)]
 ])}
 <h2>本次验收条件</h2>
 <p>独立输入至少 ${g.minInputs}，最低达标率 ${g.passPct}%，新增退步至多 ${g.regressions}，执行失败及待核上限分别为 ${g.failurePct}% 和 ${g.unknownPct}%。首声 P95 最多增加 ${g.latencyDeltaMs} ms。${method}。最低复听通数 ${g.minHearing??'未设置'}，费用上限 USD ${g.maxCost??'未设置'}。</p>
 <h2>逐题复核</h2>${details(report)}
 <p>覆盖生成报告时的全部题次，不受临时筛选影响。后续听评变化需在工作台重新生成。未包含音轨、原题标题、对话文本、系统名称、连接地址、评审人或私有编号。费用仅含已上报部分。</p>
 </body></html>`
 saveBlob('语音评测-脱敏对比报告.html',new Blob([html],{type:'text/html;charset=utf-8'}))
}

// 仅允许数值指标、服务端枚举与公共信息进入文件。新增报告字段需在这里显式选择。
const metrics=['mode','scope','original','planned','inputs','worstPass','worstUnknown','timely','quickPending',
 'unresolved','conflicts','reviewFailed','adjudicatedFail','completed','failed','unknown','missing','good',
 'hit','judged','early','regressed','fixed','reviewed','rating','severe','p95','lag','elapsedMs','reused',
 'reserved','charged','cost','blocks','pending','decision','timingPlanned','asrPlanned','asrScored',
 'asrHits','asrEdits','asrChars','commonAsr','commonEdits','commonChars']
function anonymousColumn(value,i){
 const stats=Object.fromEntries(metrics.map(key=>[key,value[key]]))
 const timing=Object.fromEntries(['asr','answer','tts','heap','wav'].map(k=>[k,value.metrics?.[k]]))
 return {version:letters[i],...stats,metrics:timing}
}

export function exportReport(type,report,saved,selected,candidate){
 if(type==='html')return exportHtml(report,saved)
 // 只导出明细表可见的列，按原字母编号。统计列和验收门槛仍描述原报告。
 const include=(_,i)=>!candidate||i===0||i===candidate
 const columns=reportColumns(report).map(anonymousColumn).filter(include)
 const kept=new Set(selected)
 const groups=new Map((report.suites||[]).map((key,i)=>[key,'题组 '+(i+1)]))
 const rows=report.rows.flatMap((r,i)=>!kept.has(r)?[]:r.calls.map((v,j)=>({
  row:i+1,suite:groups.get(r.suite)||'未分组',round:r.round,version:letters[j],status:v?.status||'缺测',
  hit:v?.hit,change:r.changes[j],waits:v?.waits?.join('|'),stop:v?.stop
 })).filter(include))
 if(type==='json')download('同题报告',{columns,rows,gate:report.gate,commonTurns:report.commonTurns,
   totalRows:report.rows.length,filteredRows:selected.length,statisticsScope:'REPORT',range:report.range||'ALL',
   excluded:report.excluded,local:report.local,compatible:report.compatible,demo:report.demo})
 else download('同题明细',[['序号','题组','重复轮次','版本','状态','命中','变化','各轮等待 ms','停声 ms'],
  ...rows.map(v=>Object.values(v))],true)
}
