import {app,$,main,actions,esc,title,link,button,empty,chip,options,dialog,modal,toast,go,reset,api,busy,rows,millis,date,modes} from '../ui.js'
import {download} from '../shared/export.js'
import {setDialog} from '../library.js'

const thresholds={minInputs:['最少独立输入',20],passPct:['最低达标率 %',80],regressions:['最多新增退步',0],failurePct:['执行失败上限 %',5],unknownPct:['待核上限 %',0],latencyDeltaMs:['首声 P95 最多增加 ms',300],maxCost:['已记录费用上限 USD',''],minHearing:['最少人工复听通数','']}
let batches=[],result,query,filter='',needle='',page=0,saved=false,chosen=[]
let generation=0,dirty=false
const scopes={CONTENT:'内容与时序',TIMING:'仅测时序'}
const hearingModes={STRICT:'人工否决阻断，分歧待核',COVERAGE:'仅检查覆盖及严重错误'}
const ref=b=>[b.id,Object.keys(b.slots)[0]]
const lookup=id=>batches.find(b=>b.id===id)
const letters='ABCDE'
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
 for(const button of main.querySelectorAll('[data-act=matrixSet],[data-act=matrixRun]'))button.disabled=true
 if($('#suiteFilter'))$('#suiteFilter').disabled=true
}
function controls(){
 invalidate()
 const jobNames=Object.fromEntries(batches.map(b=>[b.id,b.scope+' · '+b.title+' · '+b.id.slice(-6)]))
 $('#versions').innerHTML=chosen.map(([id,slot],i)=>`<div class="versionRow"><b>${letters[i]}</b>
 <select data-batch="${i}" aria-label="批次 ${letters[i]}">${options(jobNames,id)}</select>
 <select data-slot="${i}" aria-label="版本 ${letters[i]}">${options(lookup(id).slots,slot)}</select>
 ${chosen.length>2?button('removeVersion:'+i,'移除',null,'ghost'):''}</div>`).join('')
 $('#versions').onchange=e=>{
  const t=e.target
  if(t.dataset.batch!=null)chosen[+t.dataset.batch]=ref(lookup(t.value))
  if(t.dataset.slot!=null)chosen[+t.dataset.slot][1]=t.value
  controls()
 }
 $('#addVersion').disabled=chosen.length===5
}
export async function compare(id,rev){
 const [list,history]=await Promise.all([api('batches'),api('decisions')])
 if(app.revision!==rev)return
 generation++
 batches=list;query=null;result=null;dirty=false
 const original=lookup(id)||list[0]
 const frozen=id&&history.some(h=>h.id===id)
 saved=!!frozen
 chosen=original?Object.keys(original.slots).slice(0,5).map(slot=>[original.id,slot]):[]
 if(chosen.length===1)chosen.push(ref(list.find(b=>b.id!==original.id&&b.scope===original.scope)||original))
 main.innerHTML=title('版本对比与验收','按原始输入指纹和重复轮次配对，可直接比较已有批次，不会发起新的模型调用。',link('calls','通话记录','ear'))+
 (original?`<details class="panel pad" ${frozen?'':'open'}><summary>选择 2 至 5 个版本</summary><form id="analyse"><div id="versions" class="stack gap"></div>
 <div class="buttons gap"><button id="addVersion" type="button" data-act="compareAdd">增加版本</button>${button('wholeBatch','并列首批所有版本')}</div>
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
   const next={lines:chosen.map(([job,slot])=>({job,slot})),gate,suite:$('#suiteFilter')?.value??query?.suite??''}
   if(!query||JSON.stringify(next.lines)!==JSON.stringify(query.lines))next.suite=''
   busy(e.submitter,()=>renderQuery(next))
  }
 }
 if(frozen){
  const record=await api('decisions/'+id)
  if(app.revision!==rev)return
  if(original && record.columns.every(c=>lookup(c.line.job)?.slots[c.line.slot])){
   chosen=record.columns.map(c=>[c.line.job,c.line.slot])
   controls()
   query={lines:record.columns.map(c=>c.line),suite:record.suite||'',gate:record.gate}
   for(const [key,value] of Object.entries(record.gate)){
    const field=$('#analyse').elements[key]
    if(field)field.value=value??''
   }
   $('#analyse').elements.assessment.dispatchEvent(new Event('change',{bubbles:true}))
  }
  result=record;render()
 }else if(id&&lookup(id)&&Object.keys(original.slots).length>1)$('#analyse').requestSubmit()
}
actions.compareAdd=()=>{if(chosen.length<5)chosen.push(ref(batches[0]));controls()}
actions.removeVersion=i=>{chosen.splice(+i,1);controls()}
actions.wholeBatch=()=>{
 const b=lookup(chosen[0][0])
 if(Object.keys(b.slots).length<2)throw new Error('该批只有一个可选版本')
 chosen=Object.keys(b.slots).slice(0,5).map(slot=>[b.id,slot]);controls()
}
async function renderQuery(next){
 const rev=app.revision
 invalidate('正在重新计算，旧报告暂不可保存或导出。')
 const ticket=++generation
 try{
  const data=await api('compare',next)
  if(rev!==app.revision||ticket!==generation)return
  const before=result
  result=data;query=next;saved=false;dirty=false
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
 filter='';needle='';page=0
 const c=result.columns
 const show=v=>v??'—'
 const timing=result.gate.assessment==='TIMING'
 const counts=[...new Set(c.map(v=>v.inputs))]
 const distinct=result.revision&&result.compatible&&counts.length===1?' · '+counts[0]+' 个独立输入':''
 const scope=scopes[result.gate.assessment]||'旧版规则'
 const policy=hearingModes[result.gate.hearingPolicy]||'历史快照仅供查看'
 $('#matrix').innerHTML=`<section class="panel pad">
 <div class="spread"><h2>${saved?'验收快照':'同题报告'} · ${result.rows.length} 个题次${distinct}</h2>
 <fieldset class="buttons matrixTools">${saved?'':button('freezeCompare','保存验收快照','sets','primary')}${button('exportMatrix:csv','脱敏 CSV')+button('exportMatrix:json','脱敏 JSON')}</fieldset></div>
 ${changes(before)}
 <div class="buttons gap">${chip(scope,timing?'amber':'blue')}<strong>独立输入至少 ${result.gate.minInputs} 条 · 达标率 ≥ ${result.gate.passPct}%</strong><span>${policy}${result.suite?' · '+esc(result.suite):''}</span></div>
 ${timing?'<p class="hint">当前结论只适用于时序，未验收回答内容。</p>':''}
 ${!result.revision?'<p class="hint">此快照使用旧版统计，未按新规则复核，请重新生成后再用于验收。</p>':''}
 <p>全路执行完整 ${result.complete} 组 · 共同有效首声 ${result.commonTurns} 个话轮。任一路缺失或抢答的话轮均不计入共同 P95。</p>
 ${!result.compatible||!result.commonTurns?`<p class="hint">${result.demo?'离线示例只验证流程。':!result.compatible?'采集口径或线路有差异，只展示观察结果。':'没有共同有效话轮，暂不判断速度优劣。'}</p>`:''}
 ${!saved?`<label>单独查看题组<select id="suiteFilter">${options({'':'全部题组',...Object.fromEntries(result.suites.map(k=>[k,k]))},result.suite)}</select></label>`:''}
 <div class="table-wrap"><table class="matrix"><thead><tr><th>比较项</th>${c.map((v,i)=>`<th>${letters[i]} · ${esc(v.system)}<p>${esc(v.title)}</p></th>`).join('')}</tr></thead><tbody>
 ${metric('验收',v=>chip(v.decision,v.decision==='通过'?'green':v.decision==='不通过'?'red':'blue'))}
 ${metric('理由', (v,i)=>i?esc([...v.blocks,...v.pending].join('、')||'本次条件均满足'):'—')}
 ${metric('原计划 / 本次范围',v=>v.original+' / '+v.planned)}
 ${metric('完成 / 失败 / 缺测',v=>v.completed+' / '+v.failed+' / '+v.missing)}
 ${metric('文字命中 / 可判',v=>v.hit+' / '+v.judged)}
 ${metric('时序达标 / 计划通数',v=>v.timely==null||v.scope==='V8'?'—':v.timely+' / '+v.planned)}
 ${metric('达标 / 待核',v=>v.scope==='V8'?'历史口径':v.good+' / '+v.unknown)}
 ${metric('每遍均达标 / 独立输入',v=>v.scope==='V8'?'—':v.worstPass+' / '+v.inputs)}
 ${metric('退步 / 修复',(v,i)=>i&&v.scope!=='V8'?v.regressed+' / '+v.fixed:'—')}
 ${metric('共同首声 P95',v=>millis(v.p95))}
 ${metric('抢答 / 严重错误',v=>v.scope==='V8'?'—':v.early+' / '+v.severe)}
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
 <p>相同原声、顺序、间隔、模式、指令与编码按一个独立输入取最差结果。修改预期文字不会增加样本数。严重错误始终阻断。题组切换会重新计算，下面的搜索只筛选明细。旧报告未提供的指标不用于放行。费用只认目标主动上报的增量。阶段耗时为已成功返回的 HTTP 请求按通取均值再平均。JVM 堆按 500 ms 采样，不含外部模型进程。</p></details>
 </section><section class="panel"><div class="panelHead"><h2>逐题证据</h2><div class="buttons"><input type="search" placeholder="搜索题目" id="rowSearch">
 <select id="changeFilter" aria-label="变化筛选">${options({'':'全部变化',退步:'退步',修复:'修复',缺测:'缺测',待核:'待核',仍失败:'仍失败',保持:'保持',口径不同:'口径不同',text:'仅查看文字命中变化',manual:'人工否决或未决'},'')}</select>
 ${button('matrixSet','保存筛选为回归集')+button('matrixRun','用原题新建评测')}</div></div><div id="matrixRows"></div></section>`
 if($('#suiteFilter'))$('#suiteFilter').onchange=e=>{const next={...query,suite:e.target.value};busy(null,()=>renderQuery(next))}
 $('#changeFilter').onchange=e=>{filter=e.target.value;page=0;draw()}
 $('#rowSearch').oninput=e=>{needle=e.target.value;page=0;draw()}
 draw()
}
function matches(row){
 if(filter==='text')return row.calls[0]?.hit!=null&&row.calls.slice(1).some(c=>c?.hit!=null&&c.hit!==row.calls[0].hit)
 if(filter==='manual')return row.calls.some(c=>c?.review?.pending||c?.review?.rejected||['ISSUE','UNSURE'].includes(c?.review?.quick))
 return !filter||row.changes.slice(1).includes(filter)
}
const selected=()=>result.rows.filter(r=>matches(r)&&r.title.toLowerCase().includes(needle.toLowerCase()))
function draw(){
 const list=selected(),start=page*40
 $('#matrixRows').innerHTML=rows(['题目',...result.columns.map((v,i)=>letters[i]+' · '+v.system)],list.slice(start,start+40).map(row=>`<tr><td class="name">${esc(row.title)}<p>${esc(row.suite)} · 第 ${row.round} 遍</p></td>${row.calls.map((v,i)=>!v?'<td>缺测</td>':`<td>${chip(i?row.changes[i]:v.verdict,row.changes[i]==='退步'?'red':'')}${v.review?.rejected?chip('人工否决','red'):v.review?.pending?chip('听评未决','amber'):['ISSUE','UNSURE'].includes(v.review?.quick)?chip('复听待核','amber'):''}<p>${v.hit==null?'不可判':v.hit?'命中':'未命中'} · ${v.waits.map(millis).join(' / ')||'—'}</p>${v.id?link((v.verdict==='V8'?'detail/':'calls/')+v.id,'复听','ear','text'):''}</td>`).join('')}</tr>`).join(''),'labTable')+
 group(list.length+' 组', (page?button('matrixPage:prev','上一页'):'')+(list.length>start+40?button('matrixPage:next','下一页'):''))
}
actions.matrixPage=key=>{page+=key==='prev'?-1:1;draw()}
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
 reset({samples:samples()});go('new')
}
function requireFresh(){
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
 const cols=result.columns.map(({line,title,system,route,...v},i)=>({version:letters[i],...v}))
 const detail=selected().flatMap((r,i)=>r.calls.map((v,j)=>({row:i+1,suite:r.suite,round:r.round,version:letters[j],status:v?.status||'缺测',hit:v?.hit,change:r.changes[j],waits:v?.waits.join('|'),stop:v?.stop})))
 if(type==='json')download('同题报告',{columns:cols,rows:detail,gate:result.gate,commonTurns:result.commonTurns})
 else download('同题明细',[['序号','题组','重复轮次','版本','状态','命中','变化','各轮等待 ms','停声 ms'],...detail.map(v=>Object.values(v))],true)
}
