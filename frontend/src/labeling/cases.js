import {app,$,modal,api,dialog,button,esc,link,go,busy,reset,chip,draft,options} from '../ui.js'
import {ms} from './jobs.js'
import {caseNames,waitModes,waitSummary,tailWarning,canConvert,canRecognize} from './case-range.js'

const criteria={
 ASR:'只核对该段客户原话与系统最终识别结果。参考文字不会作为回答指令发送。无识别文字就留待复听。',
 REPLY:'以确认的句末为计时起点。提前开口记抢答，超过 3 秒记迟答。',
 WAIT:'停顿期间不能开口。默认还检查用户续说时有无抢答，找不到续说时保留待核。',
 CONTINUE:'客户发出附和时必须有旧回答在播。若因此清空播报则标为误停，缺少重叠证据时不判通过。',
 STOP:'客户打断时须有旧回答在播。核对旧回答是否在 800 毫秒内停止，缺少停播证据时转复听。'
}
export function preparePlan(sample,title,regression=false,basis=''){
 const samples=[...new Set(Array.isArray(sample)?sample:[sample])]
 if(!samples.length||samples.length>400)throw new Error('请选取 1 至 400 条不同的用例')
 const ask=samples.length===1&&!regression?'要用这条用例新建评测吗？':'要用 '+samples.length+' 题重建评测草稿吗？'
 if((draft.samples?.length||draft.targets?.length||draft.basis||draft.title)&&!window.confirm(ask+'已有选题和系统选择会重置。'))return
 reset({samples,title:title.slice(0,95),...(basis&&!regression?{basis,basisSlot:'A'}:{})})
 if(modal.open)modal.close()
 go(regression?'regression/new/draft':'new')
}

export async function previewCase(doc,index,listen,asr=false){
 const item=doc.items[index],act=asr?'ASR':item.action
 if(asr?!canRecognize(doc,item):!canConvert(doc,item))throw new Error('先核对助手预期动作和时间范围，并保存时序确认')
 const length=doc.durationMs
 const origin='labels/'+doc.id+'/cases'
 const {fromMs:from,toMs:end,title}=await api(origin+'/defaults?version='+doc.version+'&index='+index+'&purpose='+(asr?'text':'timing'))
 if(listen.signal.aborted||modal.open)return
 const waiting=act==='WAIT'
 const candidate=waiting&&doc.items.find(i=>i.startMs>=item.endMs&&i.startMs<=item.untilMs+480&&i.endMs>=item.untilMs+60)
 dialog('生成评测用例',`<form id="labelCase">
  <div class="labelRule">${chip(caseNames[act],'blue')} v${doc.version} · 片段 ${index+1}<p>${criteria[act]}</p>${asr?'<p>已确认的参考原话　'+esc(item.text)+'</p>':''}</div>
  <label>用例名称<input name="title" maxlength="160" required value="${esc(title)}"></label>
  <div class="labGrid">
   <label>回放从（原声毫秒）<input name="fromMs" type="number" min="0" max="${item.startMs}" value="${from}" ${asr?'readonly':''} required></label>
   <label>回放至（原声毫秒）<input name="toMs" type="number" min="${item.endMs}" max="${length}" value="${end}" ${asr?'readonly':''} required></label>
  </div>
  ${waiting?`<div class="labGrid"><label>等待检查范围<select name="waitMode">${options(waitModes,'auto')}</select></label>
    <label id="confirmedEnd" hidden>续说终点（原声毫秒）<input type="number" name="resumeEndMs" disabled min="${item.untilMs+60}" max="${end}" value="${candidate?.endMs??''}" required></label></div>
   <p id="waitHint" class="small"></p>`:''}
  ${act==='REPLY'||waiting?`<label class="inline" id="captureOption"><input type="checkbox" name="captureReply">延长收音
   <span class="small">已起声或仍有待播内容时，最多录到选区后 20 秒。接话标准仍为 3 秒。</span></label>`:''}
  <p class="small">只投递客户声道，保留停顿。回放最长 120 秒。${!asr&&length>120000?'长录音已预选前后文，请核对上下文是否完整。':''}</p>
  <div class="buttons">${button('listenCase','试听客户选区','play')}${button('stopCase','停止试听',null,'text')}
   ${!asr&&end<length&&length-from<=120000?button('restoreTail','保留至原声末尾 · '+ms(length),null,'text'):''}
   ${waiting?button('listenWait','听停顿和续说',null,'text'):''}</div>
  ${act==='REPLY'?'<label>预期回答包含（选填）<input maxlength="400" name="expected" placeholder="不填时只判断时序"></label>':''}
  <label>发给被测系统的任务指令（选填）<input name="instruction" maxlength="1000" placeholder="不要填写参考答案或复核意见"></label>
  <div id="casePreview" aria-live="polite"></div>
  <div class="buttons end">${button('previewCase','核对用例','check')}<button class="primary" id="saveCase" disabled>保存到用例库</button></div>
 </form>`)
 const f=$('#labelCase'),box=$('#casePreview'),submit=$('#saveCase'),fields=f.elements
 let token=0,reviewed=null
 const value=()=>({version:doc.version,index,purpose:asr?'text':'timing',title:fields.title.value,fromMs:+fields.fromMs.value,toMs:+fields.toMs.value,
    expected:fields.expected?.value||'',instruction:fields.instruction.value,
    ...(fields.captureReply?.checked?{captureReply:true,finishPending:true}:{}),
    ...(waiting?{waitMode:fields.waitMode.value}:{}),...(['confirmed','replyConfirmed'].includes(fields.waitMode?.value)?{resumeEndMs:+fields.resumeEndMs.value}:{})})
 function updateWait(){
  if(!waiting)return
  const mode=fields.waitMode.value
  $('#captureOption').hidden=fields.captureReply.disabled=!mode.startsWith('reply')
  if(fields.captureReply.disabled)fields.captureReply.checked=false
  $('#confirmedEnd').hidden=fields.resumeEndMs.disabled=!['confirmed','replyConfirmed'].includes(mode)
  fields.resumeEndMs.max=fields.toMs.value
  $('#waitHint').textContent=`停顿 ${item.endMs}–${item.untilMs} ms。`+({
   auto:'只检查等待。向后找 480 ms，续说内停顿达 600 ms 就截止。沉默也可能通过。',
   confirmed:'核对指定句末前是否一直等待，不要求之后回答。',
   reply:'自动定位续说结束。此后须在 3 秒内接话，默认观察到选区后 5.5 秒。请避开无关的下一句。',
   replyConfirmed:'指定句末前要等待，句末后须在 3 秒内接话。选区不要包含无关的后一句。',
   pause:'只检查这段停顿，用户后续说话期间的插话不会计入。'
  })[mode]
 }
 updateWait()
 f.oninput=()=>{token++;reviewed=null;submit.disabled=true;updateWait();box.innerHTML='<p>条件已变，请重新核对用例。</p>'}
 const play=f.querySelector('[data-act="listenCase"]')
 const stop=()=>{listen.stop();listen.audio.pause()}
 play.onclick=()=>busy(play,()=>listen.seek(+fields.fromMs.value,+fields.toMs.value,doc.track))
 f.querySelector('[data-act="stopCase"]').onclick=stop
 const after=f.querySelector('[data-act="listenWait"]'),tail=f.querySelector('[data-act="restoreTail"]')
 if(after)after.onclick=()=>busy(after,()=>listen.seek(Math.max(0,item.endMs-500),Math.min(length,+fields.toMs.value),doc.track))
 if(tail)tail.onclick=()=>{fields.toMs.value=length;f.oninput()}
 modal.addEventListener('close',stop,{once:true})
 const check=f.querySelector('[data-act="previewCase"]')
 check.onclick=()=>busy(check,async()=>{
  if(!f.reportValidity())return
  const now=++token,request=value()
  const p=await api(origin+'/preview',request)
  if(token!==now||!f.isConnected)return
  reviewed={request,signature:p.signature}
  const warning=tailWarning(p,request)
  box.innerHTML=`<div class="labelRule"><b>${esc(p.title)}</b>
  <p>回放 ${ms(p.durationMs)} · ${caseNames[p.action]} · 相对回放 ${p.startMs}${p.endMs===p.startMs?'':'–'+p.endMs} ms</p>
  ${waiting?'<p>'+esc(waitSummary(p))+'</p>':''}
  ${warning?'<div class="hint"><b>请核对续说终点</b><p>'+esc(warning)+'</p>'+button('listenAfterResume','听句末和后续声音','ear','ghost')+'</div>':''}
  ${p.captureReply?'<p>延长收音 · 助手播完后保留 1.2 秒静音，最晚到选区后 20 秒。超过 120 秒的整轨需人工复听。</p>':''}
  <p>${asr?'只核对最终识别文字':p.expected?'回答包含「'+esc(p.expected)+'」':'仅判断时序'} · ${p.instruction?'含自定义任务指令':'不带额外指令'}</p>
  <small>保存只创建或复用用例，不提交任务，不加入回归计划。</small></div>`
  if(warning){
   const jump=box.querySelector('[data-act=listenAfterResume]')
   jump.onclick=()=>busy(jump,()=>listen.seek(Math.max(request.fromMs,request.resumeEndMs-650),
    Math.min(request.toMs,request.fromMs+p.afterResumeMs+900),doc.track))
  }
  submit.disabled=false
 })
 f.onsubmit=e=>{
  e.preventDefault()
  if(!reviewed||JSON.stringify(reviewed.request)!==JSON.stringify(value()))return
  const payload=reviewed
  busy(submit,async()=>{
   f.inert=true
   try{
    stop()
    const {sample,family,existing}=await api(origin,payload)
    if(!f.isConnected)return
    f.innerHTML=`<div class="labelRule"><b>${esc(sample.title)} ${existing?'已在用例库 · 复用原用例':'已保存到用例库'}</b>
      <p>${caseNames[act]} · ${ms(sample.spec.durationMs)} · 同源组 ${esc(family)}</p><p>没有启动评测。继续时请重新选择系统并核对预检结果。</p></div>
      <div class="buttons end">${button('backToLabel','继续标注')}${link('library','用例库','library')}${app.regressionEnabled?button('regCase','创建回归计划'):''}${button('runCase','去新建评测','arrow','primary')}</div>`
    f.querySelector('[data-act="runCase"]').onclick=()=>preparePlan(sample.id,sample.title)
    const reg=f.querySelector('[data-act="regCase"]')
    if(reg)reg.onclick=()=>preparePlan(sample.id,sample.title,true)
    f.querySelector('[data-act="backToLabel"]').onclick=()=>modal.close()
    modal.addEventListener('close',()=>{if(location.hash==='#labels/'+doc.id)go('labels/'+doc.id)},{once:true})
   }finally{f.inert=false}
  })
 }
}

function semanticLink(c,id,sample){
 return (c.semanticKey?'<button class="text" data-version-key="'+esc(c.semanticKey)+'">核准版本与依据</button>':'')+
  (c.semanticCurrent?link('labels/semantic/'+id+'~'+sample,'语义标注','annotate','text'):'')
}
function historyLinks(){
 for(const b of modal.querySelectorAll('[data-version-key]'))b.onclick=()=>busy(b,async()=>{
  const {historyFor}=await import('./semantic/history.js')
  await historyFor(b.dataset.versionKey,()=>b.isConnected&&modal.open)
 })
}
export function showCases(doc,cases){
 dialog('已关联的用例',cases.map((c,i)=>`<section class="labelRule"><b>${esc(c.title)}</b>
  <p>v${c.version} · 片段 ${c.itemIndex+1} · 回放原声 ${c.startMs}–${c.endMs} ms</p>
  <div class="buttons">${link('labels/'+doc.id+'/'+c.version+'~'+c.itemIndex,'查看当时标注','ear','text')}${semanticLink(c,doc.id,c.sample)}${button('openPlan:'+i,'去新建评测','arrow')}</div></section>`).join(''))
 historyLinks()
 for(const b of modal.querySelectorAll('[data-act^="openPlan:"]'))b.onclick=()=>{
  const c=cases[+b.dataset.act.split(':')[1]]
  preparePlan(c.sample,c.title)
 }
}
export async function showSources(sample){
 const rows=await api('labels/by-sample/'+sample)
 dialog('用例来源',rows.map(r=>`<section class="labelRule"><b>标注 v${r.version} · 片段 ${r.itemIndex+1}</b>
  <p>投递原声 ${r.startMs}–${r.endMs} ms</p>${link('labels/'+r.annotation+'/'+r.version+'~'+r.itemIndex,'回查原标注','ear','text')}${semanticLink(r,r.annotation,sample)}</section>`).join('')||'<p>没有可回查的标注。</p>')
 historyLinks()
}
