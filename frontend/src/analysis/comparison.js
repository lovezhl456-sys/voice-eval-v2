import {loadDraft,confirmReplacement} from '../planning/handoff.js'
import {origin,sourceNote,sourceParams,viaReport,comparisonParams} from './inspection/provenance/navigation.js'
import {matrixProof} from './inspection/provenance/exports.js'
import {app,$,main,actions,esc,title,link,button,empty,chip,options,dialog,modal,toast,go,api,busy,rows,millis,date,modes} from '../ui.js'
import {decisionPanel,scopeBadge} from './decision/index.js'
import {timingScatter,bindScatter} from './decision/scatter.js'
import {exportReport} from './share.js'
import {errorRate,recognitionOnly,reportColumns,timingCount} from '../shared/asr-metrics.js'
import {letters,reasons,focusPanel,focusControls,matchesIssue,note,retrySelected} from './findings.js'
import {setDialog} from '../library.js'
import {recheck,recheckNote} from '../regression/recheck.js'

const thresholds={minInputs:['最少独立输入',20],passPct:['最低达标率 %',80],regressions:['最多新增退步',0],failurePct:['执行失败上限 %',5],unknownPct:['待核上限 %',0],latencyDeltaMs:['首声 P95 最多增加 ms',300],maxCost:['已记录费用上限 USD',''],minHearing:['最少人工复听通数','']}
let batches=[],result,query,filter='',needle='',page=0,saved=false,chosen=[]
let generation=0,dirty=false,needsCheck=false,selectionRevision=0,custom=false
const scopes={CONTENT:'内容与时序',TIMING:'仅测时序'}
const hearingModes={STRICT:'人工否决阻断，分歧待核',COVERAGE:'仅检查覆盖及严重错误'}
const ref=b=>b?[b.id,Object.keys(b.slots)[0]]:['','']
const lookup=id=>batches.find(b=>b.id===id)
let candidate=0,restoring=null,originalNumbers=new Map(),rowNumbers=new WeakMap()
const metric=(label,fn)=>'<tr><th>'+esc(label)+'</th>'+result.columns.map((c,i)=>'<td>'+fn(c,i)+'</td>').join('')+'</tr>'
const group=(label,items)=>`<div class="buttons"><b>${label}</b>${items}</div>`
function invalidate(message='条件已修改，请重新生成报告后再保存或导出。'){
 generation++
 if(!result)return
 dirty=true
 const notice=$('#outdated')
 notice.hidden=false;notice.textContent=message
 $('#matrix').classList.add('outdated')
 $('#matrix h2').textContent='旧报告 · 请重新生成'
 $('#matrix fieldset').disabled=true
 for(const control of main.querySelectorAll('#rowPanel button,#rowPanel select,#rowPanel input,.candidate button'))control.disabled=true
 for(const view of main.querySelectorAll('#matrix .dsPanel,#matrix .dsPlot'))view.inert=true
 if($('#suiteFilter'))$('#suiteFilter').disabled=true
}
function linkedPair(){
 if(chosen.length!==2)return false
 const child=lookup(chosen[1][0])
 return !!child?.basis&&child.basis===chosen[0][0]&&child.basisSlot===chosen[0][1]&&chosen[1][1]==='B'
}
function defaultLines(original){
 if(!original)return []
 if(original.basis&&lookup(original.basis)?.slots[original.basisSlot]&&original.slots.B)
  return [[original.basis,original.basisSlot],[original.id,'B']]
 const lines=Object.keys(original.slots).slice(0,5).map(slot=>[original.id,slot])
 if(lines.length===1)lines.push(['',''])
 return lines
}
function controls(){
 invalidate()
 const jobNames={'':'请选择对比批次',...Object.fromEntries(batches.map(b=>[b.id,b.scope+' · '+b.title+' · '+b.id.slice(-6)]))}
 const related=linkedPair()
 $('#compareRange').hidden=!related
 $('#compareRange select').value=related?'FOLLOWUP':'ALL'
 $('#versions').innerHTML=chosen.map(([id,slot],i)=>`<div class="versionRow"><b>${letters[i]}</b>
 <select data-batch="${i}" aria-label="批次 ${letters[i]}">${options(jobNames,id)}</select>
 <select data-slot="${i}" aria-label="版本 ${letters[i]}">${options(lookup(id)?.slots||{'':'先选择批次'},slot)}</select>
 ${chosen.length>2?button('removeVersion:'+i,'移除',null,'ghost'):''}</div>`).join('')
 $('#versions').onchange=e=>{
  const t=e.target
  if(t.dataset.batch!=null)chosen[+t.dataset.batch]=ref(lookup(t.value))
  if(t.dataset.slot!=null)chosen[+t.dataset.slot][1]=t.value
  controls()
 }
 $('#addVersion').disabled=chosen.length===5
}
export async function compare(id,rev,section){
 const retry=/^recheck-([a-f0-9-]{36})-([B-E])$/.exec(id||'')
 if(id?.startsWith('recheck-')&&!retry)throw new Error('请从补跑任务进入对比')
 const archived=/^(benchmark|tasks)\//.test(id||'')
 const [all,history,source]=await Promise.all([api('batches?includeArchive='+archived),api('decisions'),retry?recheck(retry[1],retry[2]):null])
 if(app.revision!==rev)return
 generation++
 const list=all.filter(x=>x.scope!=='V8'||x.id===id)
 batches=list;query=null;result=null;dirty=false;needsCheck=false;custom=false
 if(retry&&(!source||!source.request.lines.every(x=>lookup(x.job)?.slots[x.slot])))
  throw new Error('没有找到完整的补跑记录与原回归门槛，请回到原始任务确认')
 const original=lookup(retry?retry[1]:id)||list[0]
 const auto=/^run-([a-f0-9-]{36})-(\d+)-(\d+)$/.exec(id||'')
 const frozen=auto||id&&history.some(h=>h.id===id)
 originalNumbers=new Map(app.samples.map(s=>[s.id,s.originalNo]))
 const memory=window.history.state?.voiceComparison
 restoring=memory?.path===location.hash?memory:null
 if((!restoring&&new URLSearchParams(location.hash.split('?')[1]).get('scope')==='local')||(restoring?.request&&!frozen&&
   !restoring.request.lines.every(x=>lookup(x.job)?.slots[x.slot]))){
  main.innerHTML=empty('原对比条件不可用','本标签页缺少原筛选或部分对比版本已不可用。请回原标签页核对，或重新选择。',link('compare','重新选择版本'))
  return
 }
 if(source)restoring={...restoring,request:source.request}
 saved=auto?'automatic':!!frozen
 const entry=origin()?(viaReport()||origin()):null
 if(entry&&!frozen&&(!lookup(id)||entry.job!==id)){
  main.innerHTML=empty('来源批次不可用','无法核对原批次，未自动选择其他报告。',link('compare','重新选择版本'))
  return
 }
 chosen=defaultLines(original)
 if(entry&&!restoring&&!frozen&&origin().paired!==false){
  const index=chosen.findIndex(([job,k])=>job===id&&k===entry.candidate)
  if(index<1){
   main.innerHTML=empty('来源候选列不可用','原批次中的候选版本不存在或尚未完成。',link('compare','重新选择版本'))
   return
  }
  restoring={candidate:index}
 }
 main.innerHTML=title('版本对比与验收','按原始输入指纹和重复轮次配对，可直接比较已有批次，不会发起新的模型调用。',(auto?link('regression/run/'+auto[1]+'~'+auto[2],'返回回归报告','back'):'')+(app.trends?link('trends','版本趋势','jobs'):'')+link('calls','通话记录','ear'))+
 sourceNote(id,'compare',entry?.candidate)+(source?recheckNote(source):'')+
 (original?`<details class="panel pad" ${frozen||source?'':'open'}><summary>选择 2 至 5 个版本</summary><form id="analyse"><div id="versions" class="stack gap"></div>
 <div class="buttons gap"><button id="addVersion" type="button" data-act="compareAdd">增加版本</button>${button('wholeBatch','并列首批所有版本')}</div>
 <label id="compareRange" hidden>原基线与复测的比较范围<select name="range">${options({FOLLOWUP:'按本次复测的题目和遍次',ALL:'完整并集，未复测项按缺测处理'})}</select></label>
 <div class="labGrid gap">
 <label>验收范围<select name="assessment">${options(scopes,'CONTENT')}</select></label>
 <label>听评规则<select name="hearingPolicy">${options(hearingModes,'STRICT')}</select></label></div>
 <p id="scopeHint" class="small"></p>
 <details class="gap"><summary>调整验收门槛</summary><div class="statGrid">${Object.entries(thresholds).map(([k,[label,val]])=>`<label>${label}<input type="number" step="${k==='maxCost'||k.endsWith('Pct')?'any':'1'}" min="${k==='minInputs'?1:0}" ${k.endsWith('Pct')?'max="100"':''} name="${k}" value="${val}" placeholder="不启用" ${val!==''?'required':''}></label>`).join('')}</div></details>
 <div class="spread gap"><span role="status" id="outdated" class="warn" hidden></span><button class="primary">生成对比报告</button></div></form></details>`:empty('还没有可以配对的任务','先完成一次固定评测，或从总览体验离线示例。',link('home','回到总览')))+
 '<div id="matrix" class="gap"></div>'+
 (history.length?`<section class="panel pad gap"><h2>已保存的验收快照</h2>${history.map(x=>`<div class="spread gap"><span>${esc(x.title)} · ${date(x.created)}</span>${link('compare/'+x.id,'查看快照')}</div>`).join('')}</section>`:'')
 if(original){
  const form=$('#analyse')
  const describe=()=>{
   $('#scopeHint').textContent=form.elements.assessment.value==='TIMING'?
    '只验证回放、首声和打断，不能证明回答正确。':'需要可判的回答文字。只检查回声、电话或静默时，请选“仅测时序”。'
  }
  controls();describe()
  form.oninput=()=>{invalidate();describe()}
  form.onchange=()=>{invalidate();describe()}
  form.onsubmit=e=>{
   e.preventDefault()
   const gate=Object.fromEntries(Object.keys(thresholds).map(k=>{
    const value=form.elements[k].value
    return [k,value===''?null:Number(value)]
   }))
   gate.assessment=form.elements.assessment.value
   gate.hearingPolicy=form.elements.hearingPolicy.value
   if(chosen.some(([job,slot])=>!job||!slot)){toast('请选择对照和候选版本');return}
   const next={lines:chosen.map(([job,slot])=>({job,slot})),gate,range:form.elements.range.value,suite:$('#suiteFilter')?.value??query?.suite??''}
   if(!query||next.range!==query.range||JSON.stringify(next.lines)!==JSON.stringify(query.lines))next.suite=''
   busy(e.submitter,()=>renderQuery(next))
  }
 }
 if(frozen){
  const record=auto?(await api('regression-runs/'+auto[1]+'/reports/'+auto[2])).pairs[+auto[3]]?.report:await api('decisions/'+id)
  if(!record)throw new Error('不存在对应的回归报告')
  if(app.revision!==rev)return
  if(original && record.columns.every(c=>lookup(c.line.job)?.slots[c.line.slot])){
   chosen=record.columns.map(c=>[c.line.job,c.line.slot])
   controls()
   query={lines:record.columns.map(c=>c.line),suite:record.suite||'',gate:record.gate,range:record.range||'ALL'}
   $('#analyse').elements.range.value=query.range
   for(const [key,value] of Object.entries(record.gate)){
    const field=$('#analyse').elements[key]
    if(field)field.value=value??''
   }
   $('#analyse').elements.assessment.dispatchEvent(new Event('change',{bubbles:true}))
  }
  if(auto&&!restoring&&section)restoring={filter:section,candidate:1}
  result=record;render()
  if(auto&&section)requestAnimationFrame(()=>{if(app.revision===rev&&!document.activeElement?.closest('#matrixRows'))$('#rowPanel')?.scrollIntoView({block:'start'})})
 }else if(restoring?.request&&restoring.request.lines.every(x=>lookup(x.job)?.slots[x.slot])){
  const prior=restoring.request
  chosen=prior.lines.map(x=>[x.job,x.slot]);controls()
  for(const [key,value] of Object.entries(prior.gate))if($('#analyse').elements[key])$('#analyse').elements[key].value=value??''
  $('#analyse').elements.range.value=prior.range||'ALL'
  $('#analyse').elements.assessment.dispatchEvent(new Event('change',{bubbles:true}))
  await renderQuery(prior,!!restoring.custom)
 }else if(id&&lookup(id)&&chosen.every(([job])=>job)){
  await renderQuery({lines:chosen.map(([job,slot])=>({job,slot})),gate:null,suite:'',range:linkedPair()?'FOLLOWUP':'ALL'},false)
 }
}
actions.compareAdd=()=>{if(chosen.length<5)chosen.push(['','']);controls()}
actions.removeVersion=i=>{chosen.splice(+i,1);controls()}
actions.wholeBatch=()=>{
 const b=lookup(chosen[0][0])
 if(!b||Object.keys(b.slots).length<2)throw new Error('请选择有多个版本的批次')
 chosen=Object.keys(b.slots).slice(0,5).map(slot=>[b.id,slot]);controls()
}
async function renderQuery(next,edited=true){
 const rev=app.revision
 invalidate('正在重新计算，旧报告暂不可保存或导出。')
 const ticket=++generation
 try{
  const data=await api('compare',next)
  if(rev!==app.revision||ticket!==generation)return
  const before=result
  result=data;query={...next,gate:data.gate};saved=false;dirty=false;custom=edited
  $('#outdated').hidden=true
  $('#matrix').classList.remove('outdated')
  render(before)
 }catch(error){
  if(rev!==app.revision||ticket!==generation)return
  invalidate('生成失败，以下仍是旧报告。请检查条件后重试。')
  throw error
 }
}
function changes(before){
 if(!before || before.revision===result.revision)return ''
 const delta=result.columns.slice(1).map((column,i)=>{
  const old=before.columns[i+1]
  if(!old || old.line.job!==column.line.job || old.line.slot!==column.line.slot)return letters[i+1]+' 更换了版本'
  const changed=[['decision','结论'],['inputs','独立输入'],['reviewed','已听'],['reviewFailed','人工否决'],['severe','严重错误'],['unresolved','未决'],['quickPending','复听待核']].filter(([k])=>old[k]!==column[k])
  return changed.length?letters[i+1]+' '+changed.map(([k,label])=>label+' '+(old[k]??'—')+' → '+column[k]).join('、'):''
 }).filter(Boolean)
 return '<p class="hint" role="status">'+esc(delta.join('。')||'条件或听评有更新，主要结论未变。')+' 请核对本次报告。</p>'
}
function render(before){
 filter=restoring?.filter||'';needle=restoring?.needle||'';page=restoring?.page||0
 candidate=restoring?.candidate||0
 const updated=restoring?.revision&&restoring.revision!==result.revision
 restoring=null
 const c=reportColumns(result),asr=c.some(v=>v.asrPlanned>0),textOnly=c.every(recognitionOnly)
 rowNumbers=new WeakMap(result.rows.map((row,i)=>[row,i+1]))
 if(candidate>=c.length||!Object.hasOwn(reasons,filter)){
  $('#matrix').innerHTML=empty('原候选或筛选条件已失效','请明确选择要检查的版本。',button('clearComparedScope','清空筛选'))
  return
 }
 needsCheck=!!updated
 const show=v=>v??'—'
 const timing=result.gate.assessment==='TIMING'
 const counts=[...new Set(c.map(v=>v.inputs))]
 const distinct=result.revision&&result.compatible&&counts.length===1?' · '+counts[0]+' 个独立输入':''
 const scope=textOnly&&!timing?'原话识别':scopes[result.gate.assessment]||'旧版规则'
 const analysis=result.scopeAnalysis
 const assessed=c.map((v,i)=>({...v,decision:i&&analysis?scopeBadge(analysis.columns[i],v.decision):v.decision}))
 const policy=hearingModes[result.gate.hearingPolicy]||'历史快照仅供查看'
 $('#matrix').innerHTML=`<section class="panel pad">
 <div class="spread"><h2>${saved==='automatic'?'自动回归报告':saved?'验收快照':'同题报告'} · ${result.rows.length} 个题次${distinct}</h2>
 <fieldset class="buttons matrixTools">${saved?'':button('freezeCompare','保存验收快照','sets','primary')}${button('exportMatrix:html','全批脱敏报告','archive')+button('exportMatrix:csv','筛选明细 CSV')+button('exportMatrix:json','筛选明细 JSON')+(app.admin?button('exportMatrix:local','本机核对 JSON'):'')}</fieldset></div>
 ${saved==='automatic'?'<p class="hint">这是生成当时的报告。需要正式验收时，请展开上方设置，重新生成并核对最新听评后保存快照。</p>':''}
 ${changes(before)}
 ${updated?'<p class="hint" id="matrixUpdate" role="alert">离开期间报告依据已变化。请核对重新计算的清单，确认后才能导出、保存或复测。'+button('acceptMatrix','采用最新清单')+'</p>':''}
 ${result.linked?`<p class="hint" id="coverage">本表 A 沿用原批次 ${esc(c[0].line.slot)} 版 · 原范围 ${result.baselineCount} 个题次 · 复测 ${result.followUpCount} 个 · 未覆盖 ${result.excluded} 个。${result.local?'结论仅适用于本次复测，不能代表整批。':result.excluded?'已按完整范围计入缺测。':'原题次全部覆盖。'}</p>`:''}
 <div class="buttons gap">${chip(scope,timing?'amber':'blue')}<strong>独立输入至少 ${result.gate.minInputs} 条 · 达标率 ≥ ${result.gate.passPct}%</strong><span>${policy}${result.suite?' · '+esc(result.suite):''}</span></div>
 ${timing?'<p class="hint">当前结论只适用于时序，未验收回答内容。</p>':''}
 ${!result.revision?'<p class="hint">此快照使用旧版统计，未按新规则复核，请重新生成后再用于验收。</p>':''}
 <p>全路执行完整 ${result.complete} 组${textOnly?' · 原话识别不计首声、抢答或打断。':` · 共同有效首声 ${result.commonTurns} 个话轮。任一路缺失或抢答的话轮均不计入共同 P95。`}</p>
 ${asr?`<p class="small">${c[0].commonAsr==null?'该快照未记录字符统计。':`共同可判识别题 ${c[0].commonAsr} 题次。字符错误率按字符编辑总数除以参考总字数计算，未出终稿的题单列。`}</p>`:''}
 ${!result.compatible||!textOnly&&!result.commonTurns?`<p class="hint">${result.demo?'离线示例只验证流程。':!result.compatible?'采集口径或线路有差异，只展示观察结果。':'没有共同有效话轮，暂不判断速度优劣。'}</p>`:''}
 ${!saved?`<label>单独查看题组<select id="suiteFilter">${options({'':'全部题组',...Object.fromEntries(result.suites.map(k=>[k,k]))},result.suite)}</select></label>`:''}
 ${analysis?decisionPanel(analysis):'<p class="hint">此记录未保存分栏依据，仅展示原规则结果。</p>'}
 ${timingScatter(analysis)}
 <p class="small">以下退步、修复与验收门槛均沿用原规则，执行失败可能同时计入原规则退步。</p>
 ${focusPanel({...result,columns:assessed})}
 <div class="table-wrap"><table class="matrix"><thead><tr><th>比较项</th>${c.map((v,i)=>`<th>${letters[i]} · ${esc(v.system)}<p>${esc(v.title)}</p></th>`).join('')}</tr></thead><tbody>
 ${metric('验收 · 原规则',(v,i)=>chip(assessed[i].decision,assessed[i].decision==='通过'?'green':v.decision==='不通过'?'red':'blue'))}
 ${metric('理由', (v,i)=>i?esc([...v.blocks,...v.pending].join('、')||'本次条件均满足'):'—')}
 ${metric('原计划 / 本次范围',v=>v.original+' / '+v.planned)}
 ${metric('完成 / 失败 / 缺测',v=>v.completed+' / '+v.failed+' / '+v.missing)}
 ${metric('文字命中 / 可判',v=>v.hit+' / '+v.judged)}
 ${asr?metric('识别题未计入 / 计划',v=>v.asrScored==null?'—':(v.asrPlanned-v.asrScored)+' / '+v.asrPlanned)+metric('本版字符错误率',v=>errorRate(v))+metric('共同题字符错误率',v=>errorRate(v,true)):''}
 ${textOnly?'':metric(asr?'时序达标 / 时序题':'时序达标 / 计划通数',(_,i)=>timingCount(c[i]))}
 ${metric('达标 / 待核',v=>v.scope==='V8'?'历史口径':v.good+' / '+v.unknown)}
 ${metric('每遍均达标 / 独立输入',v=>v.scope==='V8'?'—':v.worstPass+' / '+v.inputs)}
 ${metric('原规则退步 / 修复',(v,i)=>i&&v.scope!=='V8'?v.regressed+' / '+v.fixed:'—')}
 ${textOnly?'':metric('共同首声 P95',v=>millis(v.p95))}
 ${textOnly?metric('严重错误',v=>v.severe):metric('抢答 / 严重错误',v=>v.scope==='V8'?'—':v.early+' / '+v.severe)}
 ${metric('复听通数 / 平均自然度',v=>v.reviewed+' / '+show(v.rating?.toFixed(1)))}
 ${metric('快速复听待核',v=>v.scope==='V8'?'—':show(v.quickPending))}
 ${metric('听评未决 / 其中分歧',v=>v.scope==='V8'||v.unresolved==null?'—':v.unresolved+' / '+v.conflicts)}
 ${metric('人工否决 / 其中裁决否决',v=>v.scope==='V8'||v.reviewFailed==null?'—':v.reviewFailed+' / '+v.adjudicatedFail)}
 ${metric('批次总时长 / 最大调度滞后',v=>v.scope==='V8'?'—':millis(v.elapsedMs)+' / '+millis(v.lag))}
 ${metric('识别 / 回答 / 合成',v=>['asr','answer','tts'].map(k=>millis(v.metrics?.[k])).join(' / '))}
 ${metric('JVM 堆采样峰值 MiB',v=>show(v.metrics?.heap))}
 ${metric('预留 / 实报 USD',v=>v.scope==='V8'?'—':v.reserved.toFixed(4)+' / '+show(v.cost?.toFixed(4)))}
 ${metric('费用覆盖 / 新执行计划',v=>v.charged+' / '+(v.planned-v.reused))}
 ${metric('实报单通均价 USD',v=>v.charged?(v.cost/v.charged).toFixed(5):'—')}
 ${metric('线路 · 规则',v=>esc(v.mode+' · '+v.rule))}
 </tbody></table></div>
 <details class="gap"><summary>本次验收条件及版本信息</summary><p>${Object.entries(result.gate).filter(([k])=>thresholds[k]).map(([k,v])=>thresholds[k][0]+' '+(v??'未启用')).join(' · ')}</p>
 ${c.map((v,i)=>`<p>${letters[i]} · ${esc(v.line.job)} / ${esc(v.line.slot)} · 线路指纹 ${esc(v.route.slice(0,12))}</p>`).join('')}
 <p>相同原声、顺序、间隔、模式、指令与编码按一个独立输入取最差结果。修改预期文字不会增加样本数。严重错误始终阻断。题组切换会重新计算。完整脱敏报告可离线打开，包含所有题次。CSV 与 JSON 只列筛选题次和所选列。本机核对 JSON 包含指纹、投递与版本标识。旧报告未提供的指标不用于放行。费用只认目标主动上报的增量。阶段耗时为已成功返回的 HTTP 请求按通取均值再平均。JVM 堆按 500 ms 采样，不含外部模型进程。</p></details>
 </section>${focusControls(result,candidate,filter,needle)}`
 bindScatter($('#matrix'),i=>actions.isolate(i+'-'))
 if($('#suiteFilter'))$('#suiteFilter').onchange=e=>{const next={...query,suite:e.target.value};busy(null,()=>renderQuery(next))}
 $('#changeFilter').onchange=e=>{filter=e.target.value;page=0;draw()}
 $('#candidateFilter').onchange=e=>{candidate=+e.target.value;page=0;draw()}
 $('#rowSearch').oninput=e=>{needle=e.target.value;page=0;draw()}
 draw()
}
function matches(row){
 const num=originalNumbers.get(row.calls.find(c=>c?.sample)?.sample)
 const words=(row.title+' '+row.suite+' '+(num?'#'+num:'')).toLowerCase()
 return matchesIssue(row,candidate,filter)&&words.includes(needle.trim().toLowerCase())
}
const selected=()=>result.rows.filter(matches)
actions.clearComparedScope=()=>{restoring=null;render()}
actions.acceptMatrix=()=>{
 needsCheck=false
 $('#matrixUpdate')?.remove()
 draw()
}
function draw(){
 selectionRevision++
 const list=selected()
 page=Math.min(page,Math.max(0,Math.ceil(list.length/40)-1))
 const start=page*40
 const cols=result.columns.map((v,i)=>({v,i})).filter(({i})=>!candidate||!i||i===candidate)
 const canRetry=$('[data-act="retryFocus"]')
 const idx=candidate||(result.columns.length===2?1:0)
 const ready=idx&&result.columns[idx].scope==='FIXED'&&list.length&&list.every(row=>['DONE','FAILED'].includes(row.calls[idx]?.status))
 if(canRetry){
  canRetry.disabled=!ready||dirty||needsCheck
  $('#retryContext').textContent=!idx?'选定一个候选后，可沿用原遍次复测。':!ready?'选择已完成的候选通话，缺测与取消请回原任务按项补跑。':
   '将用 '+letters[idx]+' 版作为原基线，只复测筛选出的 '+list.length+' 个题次。'
 }
 for(const el of $('#matrix').querySelectorAll('[data-act^="exportMatrix:"],[data-act="matrixSet"],[data-act="matrixRun"],[data-act="freezeCompare"]')){
  const whole=['exportMatrix:html','freezeCompare'].includes(el.dataset.act)
  el.disabled=dirty||needsCheck||!whole&&!list.length
 }
 $('#rowCount').textContent='筛出 '+list.length+' / '+result.rows.length+' 个题次 · '+cols.map(x=>letters[x.i]).join('、')
 const rowHtml=row=>`<tr data-row-key="${esc(JSON.stringify(cols.map(({i})=>row.calls[i]?.id)))}"><td class="name"><span class="matrixNo">${rowNumbers.get(row)}.</span> ${esc(row.title)}<p>${esc(row.suite)} · 第 ${row.round} 遍</p></td>${cols.map(({i})=>{
  const v=row.calls[i]
  if(!v)return '<td>缺测</td>'
  const behavior=i?result.scopeAnalysis?.columns[i]?.items[rowNumbers.get(row)-1]:null
  const explanation=behavior?'<small>行为'+esc(behavior.change)+(behavior.reason?' · '+esc(behavior.reason):'')+'</small>':''
  return `<td>${chip(i?(behavior?'原规则 · ':'')+row.changes[i]:note(v),row.changes[i]==='退步'?'red':'')}${explanation}${i?'<small>'+esc(note(v))+'</small>':''}
  <p>${v.hit==null?'不可判':v.hit?'命中':'未命中'} · ${v.waits.map(millis).join(' / ')||'—'}</p>
  ${v.id?link((v.verdict==='V8'?'detail/':'calls/')+v.id,'复听','ear','text'):''}</td>`
 }).join('')}</tr>`
 $('#matrixRows').innerHTML=list.length?rows(['题目',...cols.map(({v,i})=>letters[i]+' · '+v.system)],list.slice(start,start+40).map(rowHtml).join(''),'labTable')+
  (list.length>40?group('第 '+(page+1)+' / '+Math.ceil(list.length/40)+' 页',(page?button('matrixPage:prev','上一页'):'')+(list.length>start+40?button('matrixPage:next','下一页'):'')):''):
  empty('没有匹配的题次','这组筛选不会改变上方结论。',button('clearMatrix','查看全部题次'))
 if(!dirty&&!needsCheck){
  const from=viaReport()
  const params=new URLSearchParams(from?comparisonParams(from.job,from.candidate):sourceParams())
  if(filter||needle||candidate||page||custom)params.set('scope','local')
  const path=location.hash.split('?')[0]+(params.size?'?'+params:'')
  const voiceComparison={path,request:query,revision:result.revision,filter,needle,candidate,page,custom}
  window.history.replaceState({...window.history.state,voiceComparison},'',path)
 }
}
actions.isolate=key=>{
 requireFresh()
 const [i,k]=key.split('-')
 candidate=+i;filter=k;needle='';page=0
 $('#candidateFilter').value=String(candidate);$('#changeFilter').value=filter;$('#rowSearch').value=''
 draw();$('#rowPanel').scrollIntoView({block:'start'});$('#changeFilter').focus({preventScroll:true})
}
actions.clearMatrix=()=>actions.isolate('0-')
actions.matrixPage=key=>{page+=key==='prev'?-1:1;draw()}
actions.retryFocus=()=>{
 requireFresh()
 const index=candidate||1,ticket=generation,request=selectionRevision
 if(!candidate&&result.columns.length!==2)throw new Error('先选择一个候选')
 return retrySelected({...result.columns[index],index},selected(),()=>!dirty&&!needsCheck&&ticket===generation&&request===selectionRevision)
}
function samples(){
 requireFresh()
 const list=selected().map(r=>r.calls.find(x=>x?.sample)?.sample)
 if(list.some(x=>!x)||!list.length)throw new Error('有原题尚未映射，或当前筛选为空，请检查原始录音')
 const ids=[...new Set(list)]
 if(ids.length>400)throw new Error('一次最多选择 400 题，请按题组缩小范围')
 return ids
}
actions.matrixSet=()=>setDialog(samples(),'','重点回归')
actions.matrixRun=()=>{
 if(result.demo)throw new Error('示例只能在示例报告中复测')
 const ids=samples()
 if(!confirmReplacement('将对比页当前筛选去重后的 '+ids.length+' 题带入新评测，重新选择版本？'))return
 loadDraft({samples:ids},'对比页筛选');go('new')
}
function requireFresh(){
 if(needsCheck)throw new Error('请先确认更新后的清单')
 if(dirty || !result)throw new Error('请先重新生成报告')
}
actions.freezeCompare=async()=>{
 requireFresh()
 const ticket=generation,rev=app.revision
 try{
  const {id}=await api('decisions',{title:result.columns.map(x=>x.system).join(' / ').slice(0,150),request:query,revision:result.revision})
  if(rev===app.revision&&ticket===generation)go('compare/'+id)
 }catch(error){
  if(rev!==app.revision||ticket!==generation)return
  if(error.status===409){invalidate(error.message);$('#outdated').scrollIntoView({block:'nearest'})}
  throw error
 }
}
actions.exportMatrix=type=>{
 requireFresh()
 if(type==='local'&&app.admin)return matrixProof(result,selected(),candidate,saved,filter,!!needle)
 exportReport(type,result,saved,selected(),candidate)
}
