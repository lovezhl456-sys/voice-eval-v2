import {app,modal,dialog,api,esc,chip,link,button,fail} from '../ui.js'
import {caseNames,waitSummary,tailWarning} from './case-range.js'
import {preparePlan} from './cases.js'
import {ms} from './jobs.js'
import {reviewBy} from '../shared/label-rules.js'

const endpoint='labels/batch-cases'
const group=r=>r.id+'~'+r.index
const checked=r=>r.preview&&!r.notice&&!r.saved
const available=r=>checked(r)&&!r.ambiguous

function card(r,i){
 const p=r.preview,v=r.request,source=r.title||'原记录'
 const warning=tailWarning(p,v)
 const detail='labels/'+r.id+(r.index>=0?'/'+r.version+'~'+r.index:'')
 const state=r.saved?chip(r.saved.existing?'已复用':'已保存','green'):r.notice?chip('已跳过','amber'):
  r.ambiguous?chip('多个选区 · 逐项勾选','amber'):r.linked?chip('已有用例','blue'):chip('将创建')
 const limits=p?`<div class="batchCriteria">${chip(caseNames[p.action])} <span>原声 ${v.fromMs}–${v.toMs} ms · ${ms(p.durationMs)}</span>
  ${p.captureReply?chip('延长收音','blue'):''}
  <span>${esc(reviewBy[r.reviewer]||'来源未登记')}</span>
  ${p.action==='WAIT'?`<span>${esc(waitSummary(p))}</span>`:''}</div>`:''
 return `<article class="batchCase">
   <input type="checkbox" aria-label="选择 ${esc(r.saved?.title||p?.title||source)}" data-item="${i}" ${r.selected?'checked':''} ${checked(r)?'':'disabled'}>
   <div><div class="batchTitle"><b>${esc(r.saved?.title||p?.title||source)}</b>${state}</div>
    ${limits}
    ${warning?`<p class="batchNotice">${esc(warning)}</p>`:''}
    ${r.notice?`<p class="batchNotice">${esc(r.notice)}</p>`:''}
    ${p?`<details><summary>${p.instruction?'含任务指令 · ':''}${r.reference?'含原话 · ':''}查看投递和判据</summary>
      <p>${esc(source)} · v${r.version} · 片段 ${r.index+1} · 回放内 ${p.startMs}–${p.endMs} ms</p>
      <p>${p.instruction?'任务指令　'+esc(p.instruction):'无附加指令'} · ${p.expected?'预期包含　'+esc(p.expected):'不查回答文字'}</p>
      ${r.reference?'<p>识别参考　'+esc(r.reference)+'</p>':''}
     </details>`:''}
   </div>
   ${link(detail,'回查标注','ear','text')}
  </article>`
}

export function batchCases(records,refresh,mode='normal'){
 const proof=mode==='proof',capture=mode==='capture',followUp=capture||mode==='follow-up'
 if(!records.length||records.length>200)throw new Error('请勾选 1 至 200 份录音，超过 200 份可按批次筛选')
 dialog(capture?'另存延长收音用例':followUp?'补测续说后的接话':'批量转用例',`<section id="batchCases">
  <div class="batchMode" ${followUp||proof?'hidden':''}><label>检查内容<select aria-label="批量转题用途"><option value="timing">时序和动作</option><option value="text" ${proof?'selected':''}>原话识别</option></select></label>
   <span class="small">已选 ${records.length} 份录音。只带入已确认片段，已有用例沿用原选区和指令。</span></div>
  ${capture?`<p class="hint">沿用 ${records.length} 题的客户选区、指令和判据。助手已起声或仍有待播内容时，播完后留 1.2 秒静音，最晚到选区后 20 秒。原题、原判保留，保存后需另行提交评测。</p>`:followUp?`<p class="hint">沿用 ${records.length} 道等待题的原选区和指令。先核对是否等到续说结束，再看 3 秒内有没有接话。保存会单独建题或复用相同判据，原报告保持不变。需重新采集双方，暂不发起评测。</p>`:''}
  ${proof?`<p class="hint">只预览本轮校对已确认的原话。训练录音不转题，识别参考不会加入任务指令。</p>`:''}
  <label class="inline batchReply" hidden><input type="checkbox" id="batchReply">等待题加测续说结束后 3 秒内接话<span class="small">单独建题，保留原判据</span></label>
  <label class="inline batchReply" hidden><input type="checkbox" id="batchCapture">延长收音<span class="small">仅限要求接话的题，已起声或仍有待播内容时最多录到选区后 20 秒</span></label>
  <div class="batchBar"><label class="inline"><input type="checkbox" id="batchAll" disabled>勾选无歧义的用例</label>
   <span id="batchCount" aria-live="polite"></span></div>
  <div class="batchOptions" tabindex="0" role="group" aria-label="用例预览"></div>
  <p id="batchNote" role="status"></p>
  <div class="buttons end">${button('saveBatchCases','保存或复用所选用例','check','primary')}
   ${app.regressionEnabled?button('draftReg','创建回归计划','repeat'):''}${button('draftEval','去新建评测','arrow','primary')}</div>
 </section>`,'listen batchDialog')
 const host=modal.querySelector('#batchCases'),box=host.querySelector('.batchOptions')
 const purpose=host.querySelector('select'),all=host.querySelector('#batchAll'),reply=host.querySelector('#batchReply')
 const extend=host.querySelector('#batchCapture')
 const note=host.querySelector('#batchNote'),count=host.querySelector('#batchCount')
 const action=key=>host.querySelector('[data-act="'+key+'"]')
 const submit=action('saveBatchCases'),plan=action('draftReg'),run=action('draftEval')
 let pending=false,rows=[],sequence=0,changed=false
 const live=()=>host.isConnected&&modal.open
 const accepted=()=>[...new Set(rows.map(r=>r.saved?.sample).filter(Boolean))]
 const selected=()=>rows.filter(r=>r.selected&&checked(r))
 function controls(){
  const free=rows.filter(available),chosen=selected().length
  const picked=accepted().length,issues=rows.filter(x=>x.notice).length
  all.disabled=!!pending||!free.length
  all.checked=!!free.length&&free.every(r=>r.selected)
  all.indeterminate=!all.checked&&free.some(r=>r.selected)
  count.textContent='勾选 '+chosen+' 项 · 跳过 '+issues+' 项 · 已就绪 '+picked+' 题'
  submit.hidden=!!picked&&!chosen
  submit.disabled=!!pending||!chosen||chosen>400
  purpose.disabled=proof||followUp||!!pending||!!picked
  reply.closest('label').hidden=followUp||purpose.value!=='timing'||!reply.checked&&!rows.some(r=>r.preview?.action==='WAIT')
  reply.disabled=!!pending||!!picked
  extend.closest('label').hidden=followUp||purpose.value!=='timing'||!extend.checked&&!rows.some(r=>r.preview?.action==='REPLY'||r.preview?.waitMode?.startsWith('reply'))
  extend.disabled=!!pending||!!picked
  run.hidden=!picked
  run.disabled=!!pending||picked>400
  if(plan){plan.hidden=run.hidden;plan.disabled=run.disabled}
  if(chosen>400||picked>400)note.textContent='单次评测最多 400 题，请分批选择。'
 }
 function draw(){
  const top=box.scrollTop
  box.innerHTML=rows.map(card).join('');box.scrollTop=top
  controls()
 }
 function message(){
  note.textContent=accepted().length?
   '已按用例去重。下一步只填写选题，不会启动评测或启用排期。':
   '保存会再次核对标注版本和使用权限。被跳过的项目可回查原标注。'
 }
 async function load(){
  const ticket=++sequence
  pending=true;rows=[];box.scrollTop=0;draw()
  try{
   for(let offset=0;offset<records.length;offset+=16){
    note.textContent='核对标注、选区和使用权限　'+offset+' / '+records.length
    const subset=records.slice(offset,offset+16)
    const positions=proof?Object.fromEntries(subset.map(r=>[r.id,r.positions])):undefined
    const entries=subset.map(({id,version})=>({id,version}))
    const part=followUp?await api(endpoint+'/'+mode,subset.map(({id,version,index,sample})=>({id,version,index,sample}))):
     await api(endpoint+'/preview',{purpose:purpose.value,entries,positions,requireReply:reply.checked,captureReply:extend.checked})
    if(ticket!==sequence||!live())return
    const groups=new Map()
    for(const r of part)if(r.preview)groups.set(group(r),(groups.get(group(r))||0)+1)
    for(const r of part){
     r.ambiguous=groups.get(group(r))>1
     r.selected=!!available(r)
     rows.push(r)
    }
   }
   message()
  }catch(e){
   if(live()){
    rows=[];note.textContent='预览未完成，请重新选择。'
    fail(e)
   }
  }finally{if(live()&&ticket===sequence){pending=false;draw()}}
 }
 async function save(){
  const list=selected()
  if(pending||!list.length||list.length>400)return
  pending=true;controls();box.inert=true
  modal.querySelector('#error').hidden=true
  try{
   for(let i=0;i<list.length&&live();i+=16){
    note.textContent='正在核对并保存　'+i+' / '+list.length+'。关闭后不再提交下一组。'
    const part=list.slice(i,i+16)
    const payload=part.map(r=>({id:r.id,data:{request:r.request,signature:r.preview.signature}}))
    changed=true
    const result=await api(endpoint,payload)
    if(!live())return
    if(result.length!==part.length||result.some((v,k)=>v.id!==part[k].id||v.index!==part[k].index))throw new Error('保存结果与选区不一致，请回查用例。')
    part.forEach((r,k)=>{
     r.selected=false
     if(result[k].sample)r.saved=result[k]
     else r.notice=result[k].notice||'未保存，请重新核对'
    })
   }
   message()
  }catch(e){
   if(live()){note.textContent='部分结果未收到。可重试，已保存项会复用。';fail(e)}
  }finally{if(live()){box.inert=false;pending=false;draw()}}
 }
 all.onchange=()=>{for(const r of rows.filter(available))r.selected=all.checked;message();draw()}
 box.onchange=e=>{
  const row=rows[Number(e.target.dataset.item)]
  if(row&&checked(row)){row.selected=e.target.checked;message();controls()}
 }
 purpose.onchange=()=>{reply.checked=extend.checked=false;load()}
 reply.onchange=()=>{if(!reply.checked)extend.checked=false;load()}
 extend.onchange=load
 submit.onclick=save
 function next(reg){
  const samples=accepted()
  const name=(records[0].batch&&records.every(r=>r.batch===records[0].batch)?records[0].batch:'标注复测')+' · '+samples.length+' 题'
  preparePlan(samples,name,reg)
 }
 run.onclick=()=>next(false)
 if(plan)plan.onclick=()=>next(true)
 modal.addEventListener('close',()=>{sequence++;if(changed&&location.hash==='#labels')refresh()},{once:true})
 return load()
}
