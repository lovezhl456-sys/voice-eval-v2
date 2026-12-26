import {esc,options,button,link,chip,state,rows,routes} from '../ui.js'
import {stamp,label} from './window.js'
import {errorRate,recognitionOnly,timingCount} from '../shared/asr-metrics.js'

const pct=(n,d)=>d?100*n/d:null
const ratio=(n,d)=>d?`${n} / ${d}`:'—'
const elapsed=v=>v==null?'—':v+' ms'
const rate=(n,d)=>d?(n*100/d).toFixed(1)+'%':'无可比数据'
export const metrics={
 cer:['共同题字符错误率','%',m=>pct(m.commonEdits,m.commonChars),m=>m.commonChars?m.commonEdits+' / '+m.commonChars+' 字':'无共同参考字数',
  '只比较每版都有可核对终稿的识别题。各版编辑距离总和除以共同参考字数，越低越好。插入字多时可能超过 100%。'],
 commonHit:['共同文字命中率','%',m=>pct(m.commonHit,m.commonTexts),m=>ratio(m.commonHit,m.commonTexts)+' 题次','只计算整段都完成且有明确文字判断的题次。'],
 p95:['首声 P95','ms',m=>m.p95,m=>m.commonTurns+' 个话轮','各条记录都有效的等待时间。首声越短，响应越快。'],
 p50:['首声 P50','ms',m=>m.p50,m=>m.commonTurns+' 个话轮','按共同有效话轮重新取中位数。'],
 coverage:['本版文字覆盖率','%',m=>pct(m.judged,m.planned),m=>ratio(m.judged,m.planned)+' 题次','有文字判定的题次占本段所选题次的比例。'],
 passed:['独立输入达标率','%',m=>pct(m.passed,m.inputs),m=>ratio(m.passed,m.inputs)+' 个输入','同一输入按最差遍次。待核及执行失败不计为达标。'],
 stops:['打断成功率','%',m=>pct(m.stops,m.barge),m=>ratio(m.stops,m.barge)+' 次打断','仅统计实际发生重叠且能判断停声的打断，800 ms 内停声计成功。'],
 failed:['执行失败率','%',m=>pct(m.failed,m.planned),m=>ratio(m.failed,m.planned)+' 题次','失败题次占所选题次比例，取消或未执行另计缺测。'],
 cost:['实报费用','USD',m=>m.cost,m=>ratio(m.charged,m.billable)+' 通上报','只汇总新执行且上报费用的通话，未上报与复用项不计。']
}
export function valueText(value,metric){
 const unit=metrics[metric][1]
 if(value==null)return '无可比数据'
 return unit==='USD'?'$'+Number(value.toFixed(6)):unit==='%'?value.toFixed(1)+'%':value+' ms'
}
const num=(v,unit)=>unit==='USD'?'$'+Number(v.toFixed(6)):unit==='%'?Number(v.toFixed(1))+'%':String(Math.round(v))
const abnormal=p=>p.scope!=='V8'&&p.status!=='COMPLETED'
export function plot(seg,metric,active=-1,exporting=false){
 const [title,unit,calc,info]=metrics[metric],values=seg.points.map(p=>calc(p.metrics))
 const valid=values.filter(n=>n!=null)
 if(!valid.length)return `<div class="nonePlot">无可比数据<p>${esc(metrics[metric][4])} 当前记录缺少所需证据。</p></div>`
 const max=Math.max(...valid),min=Math.min(...valid)
 const scale=unit==='USD'?Math.max(.000001,max*.1):unit==='%'?4:10
 const pad=Math.max((max-min)*.18,scale)
 const high=unit==='%'&&metric!=='cer'?Math.min(100,Math.ceil(max+pad)):Math.max(max+pad,scale)
 const low=Math.max(0,unit==='USD'?min-pad:Math.floor(min-pad))
 const n=values.length,width=Math.max(594,n*74+64),start=unit==='USD'?98:64,total=width-start-16
 const x=i=>start+total*(i+.5)/n, y=v=>v==null?183:21+148*(high-v)/(high-low)
 const grid=[0,.25,.5,.75,1].map(k=>`<line x1="${start}" y1="${21+148*k}" x2="${width-8}" y2="${21+148*k}" class="trGrid"/>
  <text x="${start-9}" y="${25+148*k}" text-anchor="end">${num(high-(high-low)*k,unit)}</text>`).join('')
 const lines=values.map((v,i)=>v!=null&&values[i-1]!=null&&!abnormal(seg.points[i].point)&&!abnormal(seg.points[i-1].point)?
  `<line class="trLine" x1="${x(i-1)}" y1="${y(values[i-1])}" x2="${x(i)}" y2="${y(v)}"/>`:'').join('')
 const points=values.map((v,i)=>{
  const c=seg.points[i],p=c.point,fail=abnormal(p),note=valueText(v,metric),position=x(i),yy=y(v)
  const hint=esc(`第 ${i+1} 条 ${p.system} · ${note} · ${info(c.metrics)}${fail?' · 运行异常':''}`)
  const revision=p.system.split(' · ').at(-1)
  const tag=exporting?'':p.scope==='V8'||seg.points.some(c=>c.point.target===p.target&&c!==seg.points[i])?stamp(p.date).slice(-5):revision.slice(0,8)
  const props=exporting?'':`role="button" tabindex="0" aria-label="${hint}" aria-pressed="${active===i}" data-point="${i}"`
  return `<g class="trPoint ${active===i?'on':''} ${fail?'err':''}" ${props}>
   ${exporting?'':'<title>'+hint+'</title>'}<rect x="${position-total/n/2+1}" y="2" width="${total/n-2}" height="215" rx="6"/>
   ${v==null?'':`<circle cx="${position}" cy="${yy}" r="5" />`}
   <text text-anchor="middle" x="${position}" y="${yy-11}">${v==null?'—':note}</text>
   <text text-anchor="middle" x="${position}" y="${exporting?204:195}">${fail?'! ':''}${String(i+1).padStart(2,'0')}</text>
   ${tag?'<text text-anchor="middle" x="'+position+'" y="211">'+esc(tag)+'</text>':''}
  </g>`
 }).join('')
 return `<div class="trPlot"><svg width="${width}" height="222" viewBox="0 0 ${width} 222" role="group" aria-label="${esc(title)}，单位 ${unit}">${grid}${lines}${points}</svg></div>`
}
const signed=(v,unit)=>v==null?'—':(v>0?'+':'')+v+unit
export function deltaHtml(d,heading,textOnly=false){
 if(!d)return `<div class="trDelta"><b>${heading}</b><p>暂无对照</p></div>`
 return `<div class="trDelta"><b>${heading}</b>
 <strong>${d.compared?`<span class="${d.regressed?'trBad':''}">${d.regressed} 退步</span> · ${d.fixed} 修复`:'无可判变化'}</strong>
 <p>配对 ${d.compared} 题次</p><p>文字 ${d.texts?signed(d.hitDelta,'')+' / '+d.texts:'—'}</p>
 ${textOnly?'':`<p>P95 ${signed(d.p95Delta,' ms')} · ${d.turns} 轮</p>`}</div>`
}
export function chart(seg,view,legacy){
 const {metric,at}=view
 const [,,calc,detail,explain]=metrics[metric]
 const {point,metrics:m,versus,previous,anomalies}=seg.points[at]
 const textOnly=seg.points.every(x=>recognitionOnly(x.metrics))
 const opts=Object.fromEntries(Object.entries(metrics).filter(([k])=>{
  if(k==='cer')return seg.points.some(x=>x.metrics.asrPlanned)
  if(textOnly&&['p50','p95','stops'].includes(k))return false
  return !legacy||!['passed','cost','stops'].includes(k)
 }).map(([k,v])=>[k,v[0]]))
 const anchor=seg.reference
 const compare=(delta,type,name)=>delta?button('trendCompare:'+type,name,null,'text'):''
 const earlier=seg.points[at-1]?.point
 return `<div class="trendChart">
 <div class="chartBody">
  <div class="spread"><div class="buttons"><h2>${legacy?'历史变化':view.axis==='VERSION'?'版本变化':'运行变化'}</h2><select id="trendMetric" aria-label="趋势指标">${options(opts,metric)}</select></div>
  ${chip((legacy?'配置 ':'记录 ')+seg.points.length+' 条')}</div>
  <div class="coverageLine"><span>共同可判 <b>${seg.commonTexts} / ${seg.planned}</b> 题次</span>
  ${textOnly?'':`<span>共同首声 <b>${seg.commonTurns}</b> 话轮</span>`}
  ${m.asrPlanned?`<span>共同识别 <b>${m.commonAsr}</b> 题次 · ${m.commonChars} 字</span>`:''}${view.notice?chip(view.notice,'amber'):''}</div>
  ${plot(seg,metric,at)}
  <p class="small">${esc(explain)} ${seg.points.length===1?'只有一条记录，暂无前后变化。':'点选编号查看该次结果。'}${!legacy?' 异常点以 ! 标记并断开。':''}</p>
 </div><div class="chartAside">
 <div class="spread"><b>${String(at+1).padStart(2,'0')}　${esc(point.system)}</b>${state(point.status)}</div>
 <p class="small">${esc(point.title)} · ${stamp(point.date)}</p>
 <div class="trNumber"><strong>${valueText(calc(m),metric)}</strong>${detail(m)}</div>
 ${m.alerts?.length?'<div class="buttons">'+m.alerts.map(a=>chip(a,'red')).join('')+'</div>':''}
 <div class="trDeltas">${deltaHtml(versus,'相对固定参照',textOnly)+deltaHtml(previous,'相对上一条',textOnly)}</div>
 ${!legacy&&m.sampleCount!=null?`<p class="small">${m.sampleCount} 题 · ${m.planned} 题次 · ${m.inputs} 个独立输入${m.small?' · 小样预警':''}<br>执行失败 ${m.failed} · 行为不可判 ${m.behaviorUnknown} · 可判 ${m.behaviorScored}<br>行为变化仅统计两侧都有可判证据的题次。</p>`:''}
 <p class="small">参照　${anchor?esc(label(anchor)):'无'}<br>上一条　${earlier?esc(label(earlier)):'无'}</p>
 <div class="buttons">${compare(versus,'base','对比参照')+compare(previous,'prev','对比上一条')}
 ${button('trendIssues','异常 '+anomalies+' 项',null,'text')}</div>
 </div></div>`
}
export const detailLink=p=>p.scope==='V8'?link(p.line.job,'原归档',null,'text'):
 link('report/'+p.line.job+(p.line.slot==='A'?'':'/all?vs='+p.line.slot),'原批次',null,'text')+
 (p.run?link('regression/run/'+p.run+(p.reportNo?'~'+p.reportNo:''),'自动报告',null,'text'):'')
export function table(seg,legacy,at,all){
 const textOnly=seg.points.every(x=>recognitionOnly(x.metrics))
 const data=seg.points.map(({point:p,metrics:m,anomalies},i)=>{
  const children=all.filter(t=>t.partial&&t.parent===p.line.job&&(t.basis?t.basis.slot===p.line.slot:t.line.slot===p.line.slot))
  return `<tr class="${at===i?'trChosen':''}"><td>${button('trendPoint:'+i,String(i+1).padStart(2,'0'),null,'ghost')}</td>
  <td class="trName"><b>${esc(p.system)}</b><p>${stamp(p.date)} · ${state(p.status)}</p>${detailLink(p)}
  ${children.map(c=>`<p>${link('report/'+c.line.job,'局部复测 · '+c.count+' 题次',null,'text')}<br>原批另有 ${Math.max(0,p.count-c.count)} 题次未覆盖</p>`).join('')}</td>
  <td>${m.completed} / ${m.planned}${m.outside?'<p>范围外 '+m.outside+' / '+p.count+'</p>':''}<p>失败 ${m.failed} · 缺测 ${m.missing}</p><p>异常 ${anomalies} 项</p></td>
  <td>${rate(m.commonHit,m.commonTexts)}<p>${ratio(m.commonHit,m.commonTexts)}</p></td>
  <td>${ratio(m.hit,m.judged)}<p>覆盖 ${rate(m.judged,m.planned)}</p><p>不可判 ${m.unjudged}</p></td>
  ${textOnly?`<td>${errorRate(m,true)}</td><td>${errorRate(m)}<p>未计入 ${m.asrPlanned-m.asrScored}</p></td>`:
    `<td>${elapsed(m.p50)} / ${elapsed(m.p95)}<p>${m.commonTurns} 轮</p></td>
    <td>抢答 ${m.early}<p>未回应 ${m.silent}</p><p>预期静默 ${m.holds}</p></td>`}
  ${legacy?'':`<td>${ratio(m.passed,m.inputs)}${textOnly?'':`<p>时序 ${timingCount(m)}</p>`}<p>待核 ${m.unknown}</p></td>
  ${textOnly?'':`<td>打断 ${ratio(m.stops,m.barge)}<p>附和误停 ${ratio(m.mistakes,m.feedback)}</p><p>无重叠 ${m.noOverlap}</p></td>`}
  <td>已听 ${m.reviewed}<p>否决 ${m.rejected} · 严重 ${m.severe}</p><p>需复听 ${m.manual}</p></td>
  <td>${m.charged?valueText(m.cost,'cost'):'未上报'}<p>上报 ${ratio(m.charged,m.billable)}</p><p>复用 ${m.reused}</p></td>`}
  </tr>`
 }).join('')
 return rows(['编号','配置与记录','完成 / 计划','共同命中','本版命中 / 可判',
  ...(textOnly?['共同题字符错误率','本版字符错误率']:['首声 P50 / P95','交互表现']),
  ...(legacy?[]:['独立达标',...(textOnly?[]:['有效重叠']),'人工意见','实报费用'])],data,'trData')
}
