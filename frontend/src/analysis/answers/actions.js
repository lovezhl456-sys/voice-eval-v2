import {api,dialog,modal,chip,busy,fail,toast,esc,options,date,statuses} from '../../ui.js'
import {batchCases} from '../../labeling/batch-cases.js'
import {download} from '../../shared/export.js'
import {chooseRetest} from './follow-up.js'
import {bindChecklist,checklistFields,explain} from './checklist.js'
import {performanceTable} from './performance.js'
import {holdoutNote} from '../../shared/holdout.js'
import {choices,qualityTable} from './quality.js'
import {timingBorder,recognizer,altStatus,candidate,unique,running,resumable,opinions,categories,machine,correctTime,exportRows,comparable,disagreed} from './data.js'

const short=t=>esc(t?.slice(0,12)||'未启用')
const taskTag=t=>t?esc(statuses[t.state]||t.state):'未开始'
const taskLabel=t=>recognizer(t)+' '+short(t.asr)+(t.judge?' · 内容 '+short(t.judge):' · 只转写')
const on=(key,fn)=>{const b=modal.querySelector(key);if(b)b.onclick=()=>busy(b,fn)}
const fmt=r=>'v'+r.version+' · '+esc(r.reviewer)+' · '+date(r.created)
const versions=v=>v.reviews.map(r=>`<article class="ansRecord"><b>${esc(opinions[r.decision])}　${fmt(r)}</b>
  ${r.checklist?'<p>'+explain(r.checklist)+'</p>':''}
  <p>${esc(r.note||'未填说明')}</p><small>${r.task?'参考核对记录 '+short(r.task)+(r.otherTask?'、'+short(r.otherTask):''):'按原声复核'}${r.evidence===v.scan.evidence?'':' · 依据已变'}</small></article>`).join('')

export function historyOf(v){
 dialog('核对记录',`<section class="ansHistory"><h3>${v.side} · ${esc(v.pair.title)}</h3>
  <p class="small">回答核对单独留存。人工意见优先，不改写时序和原评测报告。</p>
  <h3>人工复听</h3>${versions(v)||'<p>尚无人工意见</p>'}
  <h3>模型处理</h3>${v.tasks.map(t=>{
    const r=t.result,a=t.state==='DONE'&&r?.advice
    return `<article class="ansRecord"><b>${taskTag(t)} · ${date(t.updated)} · ${short(t.id)}</b>
     <p>${taskLabel(t)}</p>${t.notice?'<p>'+esc(t.notice)+'</p>':''}
     ${r?`<p>客户　${esc(r.customer.text||'未识别到文字')}${r.customer.reused?'（复用）':''}</p>
      <p>助手　${esc(r.assistant.text||'未识别到文字')}${r.assistant.reused?'（复用）':''}</p>
      ${a?`<p>${esc(categories[a.status])} · ${esc(a.reason)} · ${esc(a.code)}</p>`:''}
      <small>本通处理 ${r.elapsedMs} ms · 含解码 ${r.customer.millis+r.assistant.millis} ms${a?' · 内容核对 '+a.millis+' ms':''}</small>`:''}
    </article>`
  }).join('')||'<p>尚未处理</p>'}</section>`)
}

// 只在当前页会话的内存里保留草稿，按原声依据隔离；不把姓名和复核意见写入浏览器存储。
const opinionsInProgress=new Map()
export function review(v,desk){
 let base=v.reviews[0]?.version||0
 const seen=v.complete?.id||null,other=v.other?.id||null
 dialog('保存复听意见',`<form id="answerOpinion">
  <h3>${v.side} · ${esc(v.pair.title)}</h3>
  <div class="hint">${v.human?'当前意见 '+esc(opinions[v.human.decision])+' · '+fmt(v.human):'目前尚无复听意见'}。
  保存为新版本，不更改原报告、标注或自动采纳规则。</div>
  <p>${esc(v.text?.customer.text||'客户原声请见录音')}<br>${esc(v.text?.assistant.text||'请据实际播报核对')}</p>
  <audio controls preload="metadata" aria-label="复核时重听实播" src="./api/audio/${esc(v.take.mixed||v.take.assistant)}"></audio>
  <label>复核人<input name="reviewer" required maxlength="80" value="${esc(desk.reviewer||'')}" autocomplete="off" placeholder="姓名或工作代号"></label>
  <label>只看实际听到的回答<select name="decision" required>${options({'':'选择复听结论',...choices},'')}</select></label>
  <p class="small">请核对对象、最后补充的条件和每一问。只在确需更多信息时选必要澄清。录音不完整又无法确认的选无法判断。</p>
  <label>说明（选填）<textarea name="note" rows="3" maxlength="800" placeholder="例如，关键数字听错、只录到开头或需要前文"></textarea></label>
  ${checklistFields}
  <div id="ansRevision"></div>
  <div class="buttons end"><button type="button" data-act="close">取消</button><button class="primary">另存为 v${base+1}</button>
  ${desk.hasNext(v)?'<button type="submit" name="advance">保存并看下一通</button>':''}</div>
 </form>`)
 const form=modal.querySelector('#answerOpinion'),submit=form.querySelector('.primary')
 const checklist=bindChecklist(form)
 const advance=form.querySelector('[name=advance]')
 const key=[desk.job.id,v.id,v.scan.evidence].join('~')
 const draft=opinionsInProgress.get(key)
 let committed=false,edited=!!draft
 const sound=form.querySelector('audio')
 const cue=draft?.position??desk.playhead?.(v)
 if(cue!=null)sound.addEventListener('loadedmetadata',()=>{if(Number.isFinite(cue)&&cue>=0&&cue<sound.duration*1000)sound.currentTime=cue/1000},{once:true})
 function retain(){
  if(committed||!edited)return
  const locked=draft&&submit.hidden
  opinionsInProgress.set(key,{base:locked?draft.base:base,seen:locked?draft.seen:seen,other:locked?draft.other:other,fields:Object.fromEntries(new FormData(form)),checklist:checklist.value(),position:Math.round(sound.currentTime*1000)})
 }
 form.addEventListener('input',()=>{edited=true;retain()})
 form.addEventListener('change',()=>{edited=true;retain()})
 form.addEventListener('click',e=>{if(e.target.closest('[data-mark],[data-unmark]')){edited=true;retain()}})
 modal.addEventListener('close',()=>{sound.pause();retain()},{once:true})
 const hint=document.createElement('p')
 hint.className='small';hint.textContent='未保存的意见仅在此页面中暂存，刷新或关闭浏览器页面后清除。'
 form.querySelector('.buttons.end').before(hint)
 if(draft){
  for(const field of ['reviewer','decision','note'])form.elements.namedItem(field).value=draft.fields[field]||''
  checklist.restore(draft.checklist)
  hint.textContent='已恢复本页未提交的复核草稿。'
  if(draft.base!==base||draft.seen!==seen||draft.other!==other){
   submit.hidden=true
   if(advance)advance.hidden=true
   const box=form.querySelector('#ansRevision')
   box.innerHTML='<p role="alert">意见版本或初筛依据已更新，请先核对草稿与最新记录。</p>'+versions(v)+'<button type="button">已核对，继续编辑</button>'
   box.querySelector('button').onclick=()=>{box.replaceChildren();submit.hidden=false;if(advance)advance.hidden=false;retain();submit.focus()}
  }
 }
 form.onsubmit=e=>{
  e.preventDefault()
  if(submit.hidden||submit.disabled)return
  const next=!!advance&&e.submitter===advance
  if(advance)advance.disabled=true
  busy(submit,async()=>{
   const data=Object.fromEntries(new FormData(form))
   const body={...data,version:base,run:v.id,evidence:v.scan.evidence,task:seen,otherTask:other,checklist:checklist.value()}
   try{
    const r=await api('answers/review',body)
    committed=true;opinionsInProgress.delete(key)
    if(!desk.alive())return
    desk.reviewer=data.reviewer
    if(form.isConnected)modal.close()
    toast('复核意见已保存为 v'+r.version)
    await desk.reload([v])
    if(next&&desk.alive())desk.next(v)
   }catch(err){
    if(err.status!==409||!desk.alive()||!form.isConnected)throw err
    await desk.reload([v])
    if(!form.isConnected)return
    const latest=v.reviews[0]?.version||0
    if(latest===base)throw err
    const info=form.querySelector('#ansRevision')
    info.innerHTML=`<p role="alert">其他人已保存新版。草稿仍在，请阅读后再另存。</p>
       ${versions(v)}<button type="button">已阅读 v${latest}，继续编辑</button>`
    submit.hidden=true
    if(advance)advance.hidden=true
    info.querySelector('button').onclick=()=>{
     base=latest;submit.textContent='另存为 v'+(base+1);submit.hidden=false
     if(advance)advance.hidden=false
     info.replaceChildren();submit.focus()
    }
   }finally{if(advance)advance.disabled=false}
  })
 }
}

export function control(tasks,action,desk){
 const list=[...new Map(tasks.map(t=>[t.id,t])).values()].filter(action==='pause'?running:resumable)
 if(!list.length)return
 const label=action==='pause'?'暂停':'继续'
 const paid=action==='resume'&&list.some(t=>t.judge)
 dialog(label+'回答核对',`<section id="answerControl"><p>选中 ${list.length} 条核对任务。${action==='pause'?
 '保留已完成的转写，正在处理的阶段可以稍后继续。':'继续使用已确认的模型版本和原录音，版本变化时需要重新核对。'}不会重拨。</p>
 ${paid?'<label class="inline"><input type="checkbox" id="resumeGPT">确认继续将已选转写发给 GPT，费用计入语音日额度。</label>':''}
 <div class="buttons end"><button type="button" data-act="close">返回</button><button class="primary" ${paid?'disabled':''}>确认${label}</button></div></section>`)
 const host=modal.querySelector('#answerControl')
 const confirm=host.querySelector('#resumeGPT')
 if(confirm)confirm.onchange=()=>{host.querySelector('.primary').disabled=!confirm.checked}
 on('#answerControl .primary',async()=>{
  if(paid&&!confirm?.checked)return
  let n=0
  try{
   for(let i=0;i<list.length&&host.isConnected&&modal.open;i+=120){
    const items=list.slice(i,i+120).map(t=>({task:t.id,version:t.version}))
    n+=(await api('answers/control',{action,items,allowExternalText:paid&&confirm?.checked===true})).changed
   }
   if(!host.isConnected)return
   modal.close()
   toast('已'+label+' '+n+' 项'+(list.length>n?'，其余状态已变化':''))
  }finally{if(desk.alive())await desk.reload()}
 })
}
export function capture(calls){
 const selected=new Map()
 for(const v of calls.filter(candidate))if(v.scan.source)selected.set(v.scan.sample,{...v.scan.source,sample:v.scan.sample})
 if(!selected.size)throw new Error('没有可延长收音的接话用例')
 return batchCases([...selected.values()],()=>{},'capture')
}

export function start(calls,desk){
 const list=unique(calls).filter(v=>v.scan.ready)
 if(!list.length)throw new Error('当前范围没有需要回答且有完整双轨声音的通话')
 if(list.length>120)throw new Error('请按版本或题名缩小范围，每次最多核对 120 通')
 const {speech,judge}=desk.available
 const suggestSense=list.every(v=>v.complete?.model==='qwen'&&!v.other)
 if(!speech)throw new Error('未启用本机转写，可按原声人工复核')
 dialog('核对所选回答',`<section id="ansStart">
  <p class="hint">当前范围 ${calls.length} 通，可核对 ${list.length} 通。双方语音只在本机转写。仅转写不外发，人工意见始终优先。</p>
  <label>本机转写器<select id="ansRecognizer">${options({qwen:'Qwen3-ASR · 整段识别',sense:'SenseVoice · 整段识别'},suggestSense?'sense':'qwen')}</select></label>
  <label>处理方式<select id="ansMode">${judge?'<option value="judge">转写双方并用 GPT 核对回答</option>':''}<option value="text">仅转写双方</option></select></label>
  <p class="small">选不同转写器可对照差异。${judge?'GPT 核对回答对象和遗漏条件，不核查事实真伪。':'未挂载内容模型，可以根据转写复听。'}</p>
  <label class="inline"><input type="checkbox" checked id="ansPickAll">选择本页全部可处理项</label>
  <div class="ansChoices">${list.map((v,i)=>`<label class="inline">
   <input type="checkbox" data-pick="${i}" ${v.human?'':'checked'}>${v.side} · #${v.pair.n}　${esc(v.pair.title)}
   ${v.human?chip('已人工复核','blue'):v.task?chip(taskTag(v.task)):''}</label>`).join('')}</div>
  <div role="status" id="ansProcess"></div>
  <div class="buttons end"><button data-act="close" type="button">返回</button><button id="ansNext" class="primary">核对范围与版本</button></div>
 </section>`)
 const host=modal.querySelector('#ansStart'),mode=host.querySelector('#ansMode'),model=host.querySelector('#ansRecognizer'),all=host.querySelector('#ansPickAll')
 const boxes=[...host.querySelectorAll('[data-pick]')],note=host.querySelector('#ansProcess'),submit=host.querySelector('#ansNext')
 let plans=null,working=false
 const selected=()=>boxes.filter(b=>b.checked).map(b=>list[Number(b.dataset.pick)].id)
 const live=()=>desk.alive()&&modal.open&&host.isConnected
 function sync(){
  const n=selected().length
  all.indeterminate=n>0&&n<list.length
  all.checked=n===list.length
  for(const b of [...boxes,all,mode,model])b.disabled=working
  const consent=host.querySelector('#sendGPT')
  submit.disabled=working||!n||!!(plans&&plans[0].selection.judge&&!consent?.checked)
  submit.textContent=plans?'确认处理 '+n+' 通':'核对范围与版本 · '+n+' 通'
 }
 host.onchange=e=>{
  if(e.target.id==='sendGPT'){sync();return}
  if(e.target===all)for(const b of boxes)b.checked=all.checked
  plans=null;submit.hidden=false;note.replaceChildren();sync()
 }
 sync()
 submit.onclick=async()=>{
  if(working||!selected().length)return
  working=true;sync()
  modal.querySelector('#error').hidden=true
  let started=false
  try{
   if(!plans){
    const ids=selected(),previews=[]
    for(let i=0;i<ids.length&&live();i+=24){
     note.textContent='核对原声与工作流版本　'+i+' / '+ids.length
     const selection={ids:ids.slice(i,i+24),judge:mode.value==='judge',model:model.value}
     const p=await api('answers/preview',selection)
     if(!live())return
     if(!p.signature||p.items.length!==selection.ids.length||p.items.some((r,k)=>r.run!==selection.ids[k])||
       previews.some(x=>x.asr!==p.asr||x.judge!==p.judge))throw new Error('所选通话或引擎版本已变化，请重新核对')
     previews.push({...p,selection})
    }
    if(!live())return
    plans=previews
    const items=plans.flatMap(p=>p.items)
    const fresh=items.filter(t=>t.state==='NEW').length,done=items.filter(t=>t.state==='DONE').length
    note.innerHTML=`<p>${taskLabel(plans[0])}</p><p>新增 ${fresh} 通，复用完成项 ${done} 通，其余 ${ids.length-fresh-done} 通保持当前状态。暂停、失败项需单独继续。</p>`
    if(fresh&&plans[0].selection.judge){
     note.insertAdjacentHTML('beforeend',`<p>仅将双方转写发送给 OpenAI 的 GPT-6.3 Astra。每通至多两次判断，不发送音频、参考答案和人工意见。与 9989 电话共用每天 50 美元，北京时间零点重置。</p>
       <label class="inline"><input type="checkbox" id="sendGPT">确认发送以上 ${fresh} 通的转写并计费</label>`)
    }
    if(!fresh){
     submit.hidden=true
     await desk.reload(list)
    }
    return
   }
   const allowExternalText=host.querySelector('#sendGPT')?.checked===true
   if(plans[0].selection.judge&&!allowExternalText)throw new Error('请先确认文字外发与费用')
   let n=0
   for(const p of plans){
    if(!live())break
    note.textContent='正在提交 '+n+' / '+selected().length+' 通。关闭后停止提交下一组。'
    started=true
    const r=await api('answers/start',{selection:p.selection,signature:p.signature,allowExternalText})
    n+=r.items.filter(t=>t.state==='NEW').length
   }
   if(live()){modal.close();toast('已提交核对，新加入 '+n+' 通')}
  }catch(err){
   if(live()){
    plans=null
    note.textContent=started?'已接收的任务会保留。可用相同范围重试，完成项不重复。':'未启动核对。'
    fail(err)
   }
  }finally{
   working=false
   if(live())sync()
   if(started&&desk.alive())await desk.reload(list).catch(fail)
  }
 }
}

export function compare(calls,desk){
 const {archive}=desk
 const sides=[...new Set(calls.map(v=>v.side))].sort()
 const count=(a,fn)=>a.filter(fn).length
 const metric=(name,fn)=>`<tr><td>${name}</td>${sides.map(s=>`<td>${count(calls.filter(v=>v.side===s),fn)}</td>`).join('')}</tr>`
 const selected=new Set(calls)
 const pairs=[...new Set(calls.map(v=>v.pair))].map(p=>p.versions)
  .filter(pair=>pair.length===2&&pair.every(v=>selected.has(v)&&v.scan.ready&&machine(v)))
 const aligned=pairs.filter(([a,b])=>a.complete.asr&&a.complete.asr===b.complete.asr&&
  a.complete.judge&&a.complete.judge===b.complete.judge)
 const common=aligned.flat()
 const pairedN=aligned.length
 const topic=v=>machine(v)==='OFF_TOPIC'
 const knownMiss=v=>v.scan.required&&machine(v)&&['PARTIAL','GENERAL','OFF_TOPIC'].includes(v.human?.decision)
 const overlooked=v=>knownMiss(v)&&['DIRECT','CLARIFY'].includes(machine(v))
 const subsets=[]
 const open=(rows,label)=>rows.length?
  `<button type="button" class="ansDrill" title="回听这 ${rows.length} 通" data-subset="${subsets.push(rows)-1}">${esc(label)}</button>`:label
 const quality=qualityTable(calls,sides,open),performance=performanceTable(calls,sides,open)
 const sections={...(quality?{quality:'回答质量'}:{}),audit:'初筛与复听',...(performance?{performance:'准备与播报'}:{})}
 dialog('回答核对汇总',`<section id="ansSummary"><div class="ansSections"><div class="tabs">
  ${Object.entries(sections).map(([key,name])=>`<button type="button" data-panel="${key}">${name}</button>`).join('')}
  </div><span class="small">${archive?'只读实录':desk.partial?'本页筛选':'当前筛选'} · ${new Set(calls.map(v=>v.pair.n)).size} 题次 · ${calls.length} 通</span></div>
  ${quality?'<div data-summary="quality">'+quality+holdoutNote(desk.job.cohort)+'</div>':''}
  <div data-summary="audit">
  <h3>声音、转写与初筛</h3>
  <table><thead><tr><th>按通数统计</th>${sides.map(s=>'<th>'+esc(s)+'</th>').join('')}</tr></thead>
  <tbody>${metric('要求回答',v=>v.scan.required)}${metric('未检出持续声音',v=>['TEXT_ONLY','NO_AUDIO'].includes(v.scan.channel))}
  ${metric('疑似截尾或到上限',v=>v.scan.cut)}${metric('已有初筛',v=>!!machine(v))}
  ${Object.entries(categories).map(([key,value])=>metric(value,v=>machine(v)===key)).join('')}
  ${metric('接话临界 · 建议复测',timingBorder)}
  ${metric('原判按时且疑似跑题',v=>correctTime(v)&&machine(v)==='OFF_TOPIC')}
  ${metric('两路均有转写',v=>!!v.other)}${metric('两路文字有差异',v=>v.different)}
  ${metric('同版模型 · 两种转写分类不同',v=>v.conflict)}${metric('其中忽略格式后文字一致',v=>v.conflict&&!v.different)}${metric('两路均提示疑似跑题',v=>v.sameJudge&&machine(v)==='OFF_TOPIC'&&altStatus(v)==='OFF_TOPIC')}
  ${archive?'':metric('人工已复核',v=>!!v.human)+metric('人工判答非所问',v=>v.human?.decision==='OFF_TOPIC')+
    metric('有主表初筛且人工听到回答',comparable)+metric('其中人工与主表初筛不同',disagreed)+
    metric('有初筛，人工判漏答、泛答或跑题',knownMiss)+
    '<tr><td>其中初筛为回应或追问 · 漏检线索</td>'+sides.map(s=>{
      const rows=calls.filter(v=>v.side===s&&knownMiss(v)),misses=rows.filter(overlooked)
      return '<td>'+(rows.length?open(misses,misses.length+' / '+rows.length):'—')+'</td>'
    }).join('')+'</tr>'}</tbody></table>
  ${sides.length===2?`<h3>同一题次两版均有初筛 · ${pairs.length} 对</h3>
    <p>转写和内容模型版本相同的有 ${pairedN} 对${pairs.length===pairedN?'。':'，其余 '+(pairs.length-pairedN)+' 对不作对比。'}</p>
    ${pairedN?`<p>仅看共同分母。${sides.map(s=>s+' 版被提示疑似跑题 '+count(common,v=>v.side===s&&topic(v))+' 通').join('，')}。
      两版都提示 ${count(aligned,([a,b])=>topic(a)&&topic(b))} 对，仅 A 版 ${count(aligned,([a,b])=>topic(a)&&!topic(b))} 对，仅 ${sides[1]} 版 ${count(aligned,([a,b])=>!topic(a)&&topic(b))} 对。重复题次不可视为独立原声。</p>`:'<p>当前筛选没有可比的完整配对。</p>'}`:''}
  ${!archive&&calls.some(v=>v.human)?'<p class="small">人工意见取同一录音的最新一版，与当前主表初筛核对。未听到回答的意见不参与分类比较。复听时可能已看过机器建议，不能据此推算准确率。</p>':''}
  <p class="small">同一通有两路初筛时，主表按 Qwen3-ASR 统计。仅在内容模型版本相同时比较两路意见，不作为独立投票。初筛只判断已听到的内容是否切题，不核实事实。接近录音末尾 480 ms 仍有持续声音时，提示留意截尾。导出省略原声、题名、转写、备注和人员信息。</p>
  </div>
  ${performance?'<div data-summary="performance">'+performance+'</div>':''}
  <div class="buttons end ansSummaryActions">${!archive&&calls.some(v=>v.scan.required)?'<button type="button" id="ansRetestOpen">用筛选题复测</button>':''}
  <button id="ansCsv" class="primary">导出当前 ${calls.length} 通脱敏表</button></div>
 </section>`,'ansSummaryDialog')
 const tabs=modal.querySelectorAll('[data-panel]')
 const show=selected=>{
  for(const panel of modal.querySelectorAll('[data-summary]'))panel.hidden=panel.dataset.summary!==selected
  for(const tab of tabs){
   tab.classList.toggle('selected',tab.dataset.panel===selected)
   tab.setAttribute('aria-pressed',String(tab.dataset.panel===selected))
  }
  modal.scrollTop=0
 }
 for(const tab of tabs)tab.onclick=()=>show(tab.dataset.panel)
 show(Object.keys(sections)[0])
 for(const b of modal.querySelectorAll('[data-subset]')){
  const items=subsets[Number(b.dataset.subset)]
  b.onclick=()=>{
   if(!items.length||!desk.alive())return
   modal.close()
   desk.filterTo(items)
  }
 }
 on('#ansRetestOpen',()=>chooseRetest(calls,desk.job))
 on('#ansCsv',()=>download('回答复核-'+calls.length+'通',exportRows(calls),true))
}
