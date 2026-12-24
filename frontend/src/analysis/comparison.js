import {app,$,main,actions,esc,title,link,button,empty,chip,options,dialog,modal,toast,go,reset,api,busy,rows,millis,date,modes} from '../ui.js'
import {download} from '../shared/export.js'
import {setDialog} from '../library.js'

const thresholds={minInputs:['最少独立输入',20],passPct:['最低达标率 %',80],regressions:['最多新增退步',0],failurePct:['执行失败上限 %',5],unknownPct:['待核上限 %',0],latencyDeltaMs:['首声 P95 最多增加 ms',300],maxCost:['已记录费用上限 USD',''],minHearing:['最少人工复听通数','']}
let batches=[],result,query,filter='',needle='',page=0,saved=false,chosen=[]
const ref=b=>[b.id,Object.keys(b.slots)[0]]
const lookup=id=>batches.find(b=>b.id===id)
const letters='ABCDE'
const metric=(label,fn)=>'<tr><th>'+esc(label)+'</th>'+result.columns.map((c,i)=>'<td>'+fn(c,i)+'</td>').join('')+'</tr>'
const group=(label,items)=>`<div class="buttons"><b>${label}</b>${items}</div>`
function controls(){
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
 batches=list
 const original=lookup(id)||list[0]
 const frozen=id&&history.some(h=>h.id===id)
 saved=!!frozen
 chosen=original?Object.keys(original.slots).slice(0,5).map(slot=>[original.id,slot]):[]
 if(chosen.length===1)chosen.push(ref(list.find(b=>b.id!==original.id&&b.scope===original.scope)||original))
 main.innerHTML=title('版本对比与验收','按原始输入指纹和重复轮次配对，可直接比较已有批次，不会发起新的模型调用。',link('calls','通话记录','ear'))+
 (original?`<details class="panel pad" ${frozen?'':'open'}><summary>选择 2 至 5 个版本</summary><form id="analyse"><div id="versions" class="stack gap"></div>
 <div class="buttons gap"><button id="addVersion" type="button" data-act="compareAdd">增加版本</button>${button('wholeBatch','并列首批所有版本')}</div>
 <details class="gap"><summary>调整验收门槛</summary><div class="statGrid">${Object.entries(thresholds).map(([k,[label,val]])=>`<label>${label}<input type="number" step="${k==='maxCost'||k.endsWith('Pct')?'any':'1'}" min="0" name="${k}" value="${val}" placeholder="不启用" ${val!==''?'required':''}></label>`).join('')}</div></details>
 <div class="buttons end"><button class="primary">生成对比报告</button></div></form></details>`:empty('还没有可以配对的任务','先完成一次固定评测，或从总览体验离线示例。',link('home','回到总览')))+
 '<div id="matrix" class="gap"></div>'+
 (history.length?`<section class="panel pad gap"><h2>已保存的验收快照</h2>${history.map(x=>`<div class="spread gap"><span>${esc(x.title)} · ${date(x.created)}</span>${link('compare/'+x.id,'查看快照')}</div>`).join('')}</section>`:'')
 if(original){
  controls()
  $('#analyse').onsubmit=e=>{
   e.preventDefault()
   const gate=Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,v===''?null:Number(v)]))
   query={lines:chosen.map(([job,slot])=>({job,slot})),gate,suite:''}
   busy(e.submitter,()=>renderQuery())
  }
 }
 if(frozen){result=await api('decisions/'+id);if(app.revision===rev)render()}
 else if(id&&lookup(id)&&Object.keys(original.slots).length>1)$('#analyse').requestSubmit()
}
actions.compareAdd=()=>{if(chosen.length<5)chosen.push(ref(batches[0]));controls()}
actions.removeVersion=i=>{chosen.splice(+i,1);controls()}
actions.wholeBatch=()=>{
 const b=lookup(chosen[0][0])
 if(Object.keys(b.slots).length<2)throw new Error('该批只有一个可选版本')
 chosen=Object.keys(b.slots).slice(0,5).map(slot=>[b.id,slot]);controls()
}
async function renderQuery(){
 const rev=app.revision
 const data=await api('compare',query)
 if(rev!==app.revision)return
 result=data;saved=false;render()
}
function render(){
 filter='';needle='';page=0
 const c=result.columns
 const show=v=>v??'—'
 $('#matrix').innerHTML=`<section class="panel pad">
 <div class="spread"><h2>${saved?'验收快照':'同题报告'} · ${result.rows.length} 组输入</h2>
 <div class="buttons">${saved?'':button('freezeCompare','保存验收快照','sets','primary')}${button('exportMatrix:csv','脱敏 CSV')+button('exportMatrix:json','脱敏 JSON')}</div></div>
 <p>全路执行完整 ${result.complete} 组 · 共同有效首声 ${result.commonTurns} 个话轮。任一路缺失或抢答的话轮均不计入共同 P95。</p>
 ${!result.compatible||!result.commonTurns?`<p class="hint">${result.demo?'离线示例只验证流程。':!result.compatible?'采集口径或线路有差异，只展示观察结果。':'没有共同有效话轮，暂不判断速度优劣。'}</p>`:''}
 ${!saved?`<label>单独查看题组<select id="suiteFilter">${options({'':'全部题组',...Object.fromEntries(result.suites.map(k=>[k,k]))},result.suite)}</select></label>`:''}
 <div class="table-wrap"><table class="matrix"><thead><tr><th>比较项</th>${c.map((v,i)=>`<th>${letters[i]} · ${esc(v.system)}<p>${esc(v.title)}</p></th>`).join('')}</tr></thead><tbody>
 ${metric('验收',v=>chip(v.decision,v.decision==='通过'?'green':v.decision==='不通过'?'red':'blue'))}
 ${metric('理由', (v,i)=>i?esc([...v.blocks,...v.pending].join('、')||'本次条件均满足'):'—')}
 ${metric('原计划 / 本次范围',v=>v.original+' / '+v.planned)}
 ${metric('完成 / 失败 / 缺测',v=>v.completed+' / '+v.failed+' / '+v.missing)}
 ${metric('文字命中 / 可判',v=>v.hit+' / '+v.judged)}
 ${metric('达标 / 待核',v=>v.scope==='V8'?'历史口径':v.good+' / '+v.unknown)}
 ${metric('每遍均达标 / 独立输入',v=>v.scope==='V8'?'—':v.worstPass+' / '+v.inputs)}
 ${metric('退步 / 修复',(v,i)=>i&&v.scope!=='V8'?v.regressed+' / '+v.fixed:'—')}
 ${metric('共同首声 P95',v=>millis(v.p95))}
 ${metric('抢答 / 严重错误',v=>v.scope==='V8'?'—':v.early+' / '+v.severe)}
 ${metric('复听通数 / 平均自然度',v=>v.reviewed+' / '+show(v.rating?.toFixed(1)))}
 ${metric('批次总时长 / 最大调度滞后',v=>v.scope==='V8'?'—':millis(v.elapsedMs)+' / '+millis(v.lag))}
 ${metric('识别 / 回答 / 合成',v=>['asr','answer','tts'].map(k=>millis(v.metrics?.[k])).join(' / '))}
 ${metric('JVM 堆采样峰值 MiB',v=>show(v.metrics?.heap))}
 ${metric('预留 / 实报 USD',v=>v.scope==='V8'?'—':v.reserved.toFixed(4)+' / '+show(v.cost?.toFixed(4)))}
 ${metric('费用覆盖 / 新执行计划',v=>v.charged+' / '+(v.planned-v.reused))}
 ${metric('实报单通均价 USD',v=>v.charged?(v.cost/v.charged).toFixed(5):'—')}
 ${metric('线路 · 规则',v=>esc(v.mode+' · '+v.rule))}
 </tbody></table></div>
 <details class="gap"><summary>本次验收条件及版本信息</summary><p>${Object.entries(result.gate).map(([k,v])=>thresholds[k][0]+' '+(v??'未启用')).join(' · ')}</p>
 ${c.map((v,i)=>`<p>${letters[i]} · ${esc(v.line.job)} / ${esc(v.line.slot)} · 线路指纹 ${esc(v.route.slice(0,12))}</p>`).join('')}
 <p>验收看所有选中行。题组切换会重新计算，下面的搜索只筛选明细。旧报告未提供的指标不用于放行。费用只认目标主动上报的增量。阶段耗时为已成功返回的 HTTP 请求按通取均值再平均。JVM 堆按 500 ms 采样，不含外部模型进程。</p></details>
 </section><section class="panel"><div class="panelHead"><h2>逐题证据</h2><div class="buttons"><input type="search" placeholder="搜索题目" id="rowSearch">
 <select id="changeFilter" aria-label="变化筛选">${options({'':'全部变化',退步:'退步',修复:'修复',缺测:'缺测',待核:'待核',仍失败:'仍失败',保持:'保持',口径不同:'口径不同'},'')}</select>
 ${button('matrixSet','保存筛选为回归集')+button('matrixRun','用原题新建评测')}</div></div><div id="matrixRows"></div></section>`
 if($('#suiteFilter'))$('#suiteFilter').onchange=e=>{query.suite=e.target.value;busy(null,renderQuery)}
 $('#changeFilter').onchange=e=>{filter=e.target.value;page=0;draw()}
 $('#rowSearch').oninput=e=>{needle=e.target.value;page=0;draw()}
 draw()
}
const selected=()=>result.rows.filter(r=>(!filter||r.changes.slice(1).includes(filter))&&r.title.toLowerCase().includes(needle.toLowerCase()))
function draw(){
 const list=selected(),start=page*40
 $('#matrixRows').innerHTML=rows(['题目',...result.columns.map((v,i)=>letters[i]+' · '+v.system)],list.slice(start,start+40).map(row=>`<tr><td class="name">${esc(row.title)}<p>${esc(row.suite)} · 第 ${row.round} 遍</p></td>${row.calls.map((v,i)=>!v?'<td>缺测</td>':`<td>${chip(i?row.changes[i]:v.verdict,row.changes[i]==='退步'?'red':'')}<p>${v.hit==null?'不可判':v.hit?'命中':'未命中'} · ${v.waits.map(millis).join(' / ')||'—'}</p>${v.id?link((v.verdict==='V8'?'detail/':'calls/')+v.id,'复听','ear','text'):''}</td>`).join('')}</tr>`).join(''),'labTable')+
 group(list.length+' 组', (page?button('matrixPage:prev','上一页'):'')+(list.length>start+40?button('matrixPage:next','下一页'):''))
}
actions.matrixPage=key=>{page+=key==='prev'?-1:1;draw()}
function samples(){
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
actions.freezeCompare=async()=>{
 const {id}=await api('decisions',{title:result.columns.map(x=>x.system).join(' / ').slice(0,150),request:query})
 go('compare/'+id)
}
actions.exportMatrix=type=>{
 const cols=result.columns.map(({line,title,system,route,...v},i)=>({version:letters[i],...v}))
 const detail=selected().flatMap((r,i)=>r.calls.map((v,j)=>({row:i+1,suite:r.suite,round:r.round,version:letters[j],status:v?.status||'缺测',hit:v?.hit,change:r.changes[j],waits:v?.waits.join('|'),stop:v?.stop})))
 if(type==='json')download('同题报告',{columns:cols,rows:detail,gate:result.gate,commonTurns:result.commonTurns})
 else download('同题明细',[['序号','题组','重复轮次','版本','状态','命中','变化','各轮等待 ms','停声 ms'],...detail.map(v=>Object.values(v))],true)
}
