import {esc,link,chip,busy,toast} from '../../ui.js'
import {connect} from '../listen.js'
import {preparePlan} from '../cases.js'
import {waitSummary} from '../case-range.js'
import {fields,historyFor,textSummary} from './history.js'
import {request} from './selection.js'
import {active,approved,gaps,caption,seconds,status,dollars} from './evidence.js'

const limit={intent:150,subject:120,conditions:240,withdrawn:240,key:140,forbidden:240}
const cue=(a,b,label,cls='')=>`<button type="button" class="secondary ${cls}" data-cue="${a},${b}" title="复听 ${a} – ${b} ms">${esc(label)}</button>`
const stamp=(a,b)=>seconds(a)+' – '+seconds(b)
const names=Object.keys(fields)
const needed=(k,reply)=>k==='intent'||reply&&['subject','key'].includes(k)

function sourcePane(row){
 const s=row.source,q=s.request,p=s.preview,proof=s.coverage
 const start=q.fromMs+p.startMs,end=q.fromMs+p.endMs
 const tips=proof.hints.filter(h=>h.region!=='OUTSIDE').map(h=>`<div class="semHint">
   ${cue(Math.max(q.fromMs,h.startMs),Math.min(q.toMs,h.endMs),'听提示处')}
   <span>${h.previous?'原预标':'当前'} v${h.version} · ${esc(h.reasons.join('、'))} · ${stamp(h.startMs,h.endMs)}</span>
   ${link('labels/'+s.pin.id+'/'+h.version,'回查','arrow','text')}</div>`).join('')
 return `<div class="semEvidence">
  <div class="spread"><h2>客户原声 · 标注 v${s.pin.version}</h2>${link('labels/'+s.pin.id+'/'+s.pin.version,'回查标注','arrow','text')}</div>
  <div class="playbar" hidden><audio></audio><select aria-label="客户轨"><option value="${esc(s.track)}">客户</option></select></div>
  <div class="buttons">${cue(q.fromMs,q.toMs,'播放选区','primary')} <button type="button" id="semStop" class="text">停止</button><span class="small">${stamp(q.fromMs,q.toMs)}</span></div>
  <span id="clipStatus" class="small" role="status"></span>
  <div class="semUtterances">${s.passages.map(v=>`<div><div>${cue(v.startMs,v.endMs,'听第 '+(v.index+1)+' 段')}
   <small>${stamp(v.startMs,v.endMs)} · ${v.checked?'文字已核':'文字待核'}</small></div><p>${esc(v.text)}</p></div>`).join('')||'<p>无完整转写。请回到标注补齐原话。</p>'}</div>
  ${s.blocked?'<p class="semWarn">'+esc(s.blocked)+'</p>':''}
  ${tips}${proof.partial||proof.outside||proof.inside?`<p class="small">待处理片段　题内 ${proof.inside} · 跨界 ${proof.partial} · 题外 ${proof.outside}</p>`:''}
  ${row.alternative&&!row.task?`<label class="semTick semMode"><input type="checkbox" id="semReply" ${s.reply?'checked':''}>续说后还要接话并核对内容</label>`:''}
  <div class="semProposal">
   <b>用例草稿</b>　${chip(caption(row),'green')} ${chip(s.reply?'核对时序和内容':'只核时序')}
   <p>${esc(p.title)}</p>
   <p class="small">原轨判定位置　${start===end?seconds(start):stamp(start,end)} · ${esc(s.checkedBy==='assisted'?'辅助核时序':s.checkedBy==='reference'?'人工时序参考':'已核时序')}</p>
   ${p.action==='WAIT'?'<p>'+esc(waitSummary(p))+'</p>':''}
   ${p.expected?'<p>原文字预期　'+esc(p.expected)+'</p>':''}
   <p>${s.linked?'复用原题　'+esc(s.linked):'核准后生成一题，并检查同源与重复。'}</p>
  </div>
  ${row.active.revision?`<details class="semCurrent"><summary>当前核对要点 v${row.active.revision}</summary>${textSummary(row.active.value)}</details>`:''}
 </div>`
}

function field(k,v,reply){
 if(k==='key'&&!reply)return ''
 const required=needed(k,reply)
 return `<div class="semField">
  <label><span>${fields[k]}${required?' *':''}</span><textarea rows="2" maxlength="${limit[k]}" name="${k}" ${required?'required':''} placeholder="${required?'请核对':'无此项可留空'}">${esc(v[k])}</textarea></label>
  <label><span>原话依据</span><input maxlength="80" name="q_${k}" value="${esc(v.quotes?.[k])}" placeholder="同一段中的原文"></label>
  <div class="semHits" data-for="${k}"></div></div>`
}
function reviewForm(row,bound){
 const s=row.source,a=row.task,locked=active(row),signed=row.versions[0]
 const v=signed?.reference.draft||a?.suggestion?.draft||{}
 const note=signed?'核准人 '+esc(signed.reviewer)+' · 判据 v'+signed.revision:
  a?.suggestion?'Astra 草稿，需核对意图、对象和所有仍有效的条件。':bound?'可对照客户原话手工填写。':'可按客户原话手工填写，或在左侧勾选后起草。'
 return `<form id="semReview" autocomplete="off">
  <h2>语义判据　${chip(status(row),signed?'green':'amber')}</h2><p class="small">${note}</p>
  ${a?`<p class="small">${esc(a.model)} · 第 ${a.attempt} 次 · ${active(row)?'等待回执':dollars(a.nanoUsd)}</p>`:''}
  ${a?.state==='BUSY'?'<p class="semWarn">处理器或网关并发已满，未调用模型。可待空闲后重新选择。</p>':''}
  ${a?.state==='BUDGET'?'<p class="semWarn">网关未接单，请先核对共享额度和计费状态。</p>':''}
  ${a?.state==='UNKNOWN'?'<p class="semWarn">未收到模型回执，费用待核。重新提交可能再次计费。</p>':''}
  ${!s.reply?'<p class="semWarn">本题不要求实答。核准只保留意图和时序依据，不增加答案判据。</p>':''}
  ${gaps(row).length?'<p class="semWarn">需核实　'+esc(gaps(row).join('。'))+'</p>':''}
  <fieldset ${locked?'disabled':''}>
  ${names.map(k=>field(k,v,s.reply)).join('')}
  ${s.reply?`<label class="semTick"><input type="checkbox" name="clarify" ${v.allowClarify?'checked':''}>允许必要澄清</label>`:''}
  <p id="semGaps" class="small" role="status"></p>
  <div class="semSign">
   <label>核准人<input name="reviewer" required maxlength="50" placeholder="填写姓名或代号"></label>
   <label class="semTick"><input type="checkbox" required name="heard">已听原声，核实转写、提示和证据缺口</label>
   <label class="semTick"><input type="checkbox" required name="confirmed">确认本版动作、选区和以上判据</label>
   ${s.reply&&row.active.revision?`<label class="semTick"><input type="checkbox" required name="append">保留原要点 v${row.active.revision}，另存新修订</label>`:''}
   <button type="submit" class="primary">${signed?'核准为新版本':s.linked?'核准并复用用例':'核准并生成用例'}</button>
  </div></fieldset></form>`
}

export function review(host,row,options){
 const {source:s,task}=row,bound=!!options.confirm
 host.innerHTML=`<div class="spread semTitle"><div><b>${esc(s.name)}</b><small>　片段 ${s.pin.index+1}</small></div>
  <div class="buttons">${bound?'<button type="button" data-pair="return">返回本题</button>':`${approved(row)?'<button id="semRun" type="button">去新建评测</button>':''}
  ${task||approved(row)?'<button id="semHistory" type="button">版本与回执</button>':''}
  <button id="semNext" class="secondary" type="button">下一题</button>`}</div></div>
  <div class="semColumns">${sourcePane(row)}${reviewForm(row,bound)}</div>`
 const one=q=>host.querySelector(q)
 const listen=connect({track:s.track,durationMs:s.request.toMs},host)
 one('#semStop').onclick=listen.stop
 if(one('#semReply'))one('#semReply').onchange=e=>{if(!options.toggle())e.target.checked=s.reply}
 if(one('#semHistory'))one('#semHistory').onclick=e=>busy(e.currentTarget,()=>historyFor(s.pin.key,options.alive))
 if(one('#semRun'))one('#semRun').onclick=()=>preparePlan(s.linked,s.preview.title)
 if(!bound)one('#semNext').onclick=options.next
 host.onclick=e=>{
  const control=e.target.closest('[data-cue]')
  if(!control)return
  const [a,b]=control.dataset.cue.split(',').map(Number)
  busy(control,()=>listen.seek(a,b,s.track))
 }
 const form=one('form'),el=k=>form.elements.namedItem(k)
 function changes(){
  const d={quotes:{},gap:'',allowClarify:!!el('clarify')?.checked}
  const gaps=[]
  for(const k of names){
   const box=one('[data-for="'+k+'"]')
   const value=d[k]=el(k)?.value.trim()||'',q=d.quotes[k]=el('q_'+k)?.value.trim()||''
   if(!box)continue
   const matches=q?s.passages.filter(p=>p.text.includes(q)):[]
   const missing=!value?(needed(k,s.reply)||!!q):!matches.length
   if(missing)gaps.push(fields[k])
   box.classList.toggle('bad',missing)
   box.innerHTML=!value?(q?'移除引用':missing?'待填写':''):matches.length?
    matches.map(p=>cue(p.startMs,p.endMs,'听第 '+(p.index+1)+' 段')).join(''):'需逐字引用'
  }
  one('#semGaps').textContent=gaps.length?'待补依据　'+gaps.join('、'):'已填项都有原文位置。听点精确到片段，仍需复听。'
  return d
 }
 changes()
 form.oninput=()=>{options.dirty(true);changes()}
 form.onsubmit=e=>{
  e.preventDefault()
  const draft=changes()
  if(form.querySelector('.bad')){
   form.querySelector('.bad').closest('.semField').querySelector('input').focus()
   return toast('请先补齐所列依据')
  }
  const data={pin:s.pin,revision:row.versions[0]?.revision||0,rubric:row.active.revision,attempt:task?.attempt??null,
    draft,reviewer:el('reviewer').value.trim(),heard:el('heard').checked,confirmed:el('confirmed').checked,append:!!el('append')?.checked}
  if(bound)return options.confirm(data,e.submitter)
  busy(e.submitter,async()=>{
   options.saving(true)
   form.inert=true
   try{
    const out=await request('publish',data)
    options.dirty(false)
    toast((out.reused?'已复用用例':'已生成用例')+' · 判据 v'+out.revision)
    await options.saved()
   }finally{options.saving(false);form.inert=false}
  })
 }
}
