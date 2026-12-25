import {$,modal,api,dialog,button,esc,link,go,busy,reset,chip,draft} from '../ui.js'
import {moves,ms} from './jobs.js'

const caseNames={...moves,ASR:'原话识别'}
const criteria={
 ASR:'只核对该段客户原话与系统最终识别结果。参考文字不会作为回答指令发送。无识别文字就留待复听。',
 REPLY:'以确认的句末为计时起点。提前开口记抢答，超过 3 秒记迟答。',
 WAIT:'检查确认的停顿区间内是否起声。保留后续原声，已有播报跨过起点时转人工复听。',
 CONTINUE:'客户发出附和时必须有旧回答在播。若因此清空播报则标为误停，缺少重叠证据时不判通过。',
 STOP:'客户打断时须有旧回答在播。核对旧回答是否在 800 毫秒内停止，缺少停播证据时转复听。'
}
export const caseSource=doc=>!doc.allowed&&['evaluation','dev','holdout'].includes(doc.split)
export const canConvert=(doc,v)=>caseSource(doc)&&!v.machine&&(v.reviews?.timing??['timing','approved'].includes(v.status))&&
 Object.hasOwn(moves,v.action)&&(v.action!=='WAIT'||v.untilMs>v.endMs)
export const canRecognize=(doc,v)=>caseSource(doc)&&!v.machine&&!!v.text?.trim()&&(v.reviews?.text??['transcribed','approved'].includes(v.status))
export function preparePlan(sample,title){
 if((draft.samples?.length||draft.targets?.length||draft.basis)&&!window.confirm('要用这条用例新建评测吗？已有未提交的选题和系统选择会重置。'))return
 reset({samples:[sample],title});if(modal.open)modal.close();go('new')
}

export function previewCase(doc,index,audio,seek,asr=false){
 const item=doc.items[index],act=asr?'ASR':item.action
 if(asr?!canRecognize(doc,item):!canConvert(doc,item))throw new Error('先核对助手预期动作和时间范围，并保存时序确认')
 const length=doc.durationMs
 const from=asr?item.startMs:act==='REPLY'&&doc.items.some(v=>v.endMs<=item.startMs)?Math.max(0,item.startMs-180):
   length<=120000?0:Math.max(0,item.startMs-12000)
 const next=doc.items.filter(v=>v.startMs>item.endMs).map(v=>v.startMs)
 const end=asr?item.endMs:Math.min(length,from+120000,act==='REPLY'?Math.min(item.endMs+400,...next):
   length<=120000?length:Math.max(item.endMs,item.untilMs||0)+3000)
 const origin='labels/'+doc.id+'/cases'
 dialog('生成评测用例',`<form id="labelCase">
  <div class="labelRule">${chip(caseNames[act],'blue')} v${doc.version} · 片段 ${index+1}<p>${criteria[act]}</p>${asr?'<p>已确认的参考原话　'+esc(item.text)+'</p>':''}</div>
  <label>用例名称<input name="title" maxlength="160" required value="${esc((doc.title.slice(0,125)+' · '+caseNames[act]+' · '+ms(item.endMs)).slice(0,160))}"></label>
  <div class="labGrid">
   <label>回放从（原声毫秒）<input name="fromMs" type="number" min="0" max="${item.startMs}" value="${from}" ${asr?'readonly':''} required></label>
   <label>回放至（原声毫秒）<input name="toMs" type="number" min="${item.endMs}" max="${length}" value="${end}" ${asr?'readonly':''} required></label>
  </div>
  <p class="small">只投递客户声道，保留停顿。回放最长 120 秒。${!asr&&length>120000?'长录音已预选前后文，请核对上下文是否完整。':''}</p>
  <div class="buttons">${button('listenCase','试听客户选区','play')}</div>
  ${act==='REPLY'?'<label>预期回答包含（选填）<input maxlength="400" name="expected" placeholder="不填时只判断时序"></label>':''}
  <label>发给被测系统的任务指令（选填）<input name="instruction" maxlength="1000" placeholder="不要填写参考答案或复核意见"></label>
  <div id="casePreview" aria-live="polite"></div>
  <div class="buttons end">${button('previewCase','核对用例','check')}<button class="primary" id="saveCase" disabled>保存到用例库</button></div>
 </form>`)
 const f=$('#labelCase'),box=$('#casePreview'),submit=$('#saveCase'),fields=f.elements
 let token=0,reviewed=null
 const value=()=>({version:doc.version,index,purpose:asr?'text':'timing',title:fields.title.value,fromMs:+fields.fromMs.value,toMs:+fields.toMs.value,
    expected:fields.expected?.value||'',instruction:fields.instruction.value})
 f.oninput=()=>{token++;reviewed=null;submit.disabled=true;box.innerHTML='<p>条件已变，请重新核对用例。</p>'}
 const play=f.querySelector('[data-act="listenCase"]')
 play.onclick=()=>busy(play,()=>seek(+fields.fromMs.value,+fields.toMs.value,doc.track))
 modal.addEventListener('close',()=>audio.pause(),{once:true})
 const check=f.querySelector('[data-act="previewCase"]')
 check.onclick=()=>busy(check,async()=>{
  if(!f.reportValidity())return
  const now=++token,request=value()
  const p=await api(origin+'/preview',request)
  if(token!==now||!f.isConnected)return
  reviewed={request,signature:p.signature}
  box.innerHTML=`<div class="labelRule"><b>${esc(p.title)}</b>
  <p>回放 ${ms(p.durationMs)} · ${caseNames[p.action]} · 相对回放 ${p.startMs}${p.endMs===p.startMs?'':'–'+p.endMs} ms</p>
  <p>${asr?'只核对最终识别文字':p.expected?'回答包含「'+esc(p.expected)+'」':'仅判断时序'} · ${p.instruction?'含自定义任务指令':'不带额外指令'}</p>
  <small>保存只创建或复用用例，不提交任务，不加入回归计划。</small></div>`
  submit.disabled=false
 })
 f.onsubmit=e=>{
  e.preventDefault()
  if(!reviewed||JSON.stringify(reviewed.request)!==JSON.stringify(value()))return
  const payload=reviewed
  busy(submit,async()=>{
   f.inert=true
   try{
    const {sample,family}=await api(origin,payload)
    if(!f.isConnected)return
    f.innerHTML=`<div class="labelRule"><b>${esc(sample.title)} 已在用例库</b>
      <p>${caseNames[act]} · ${ms(sample.spec.durationMs)} · 同源组 ${esc(family)}</p><p>没有启动评测。继续时请重新选择系统并核对预检结果。</p></div>
      <div class="buttons end">${button('backToLabel','继续标注')}${link('library','用例库','library')}${button('runCase','去新建评测','arrow','primary')}</div>`
    f.querySelector('[data-act="runCase"]').onclick=()=>preparePlan(sample.id,sample.title)
    f.querySelector('[data-act="backToLabel"]').onclick=()=>modal.close()
    modal.addEventListener('close',()=>{if(location.hash==='#labels/'+doc.id)go('labels/'+doc.id)},{once:true})
   }finally{f.inert=false}
  })
 }
}

export function showCases(doc,cases){
 dialog('已关联的用例',cases.map((c,i)=>`<section class="labelRule"><b>${esc(c.title)}</b>
  <p>v${c.version} · 片段 ${c.itemIndex+1} · 回放原声 ${c.startMs}–${c.endMs} ms</p>
  <div class="buttons">${link('labels/'+doc.id+'/'+c.version+'~'+c.itemIndex,'查看当时标注','ear','text')}${button('openPlan:'+i,'去新建评测','arrow')}</div></section>`).join(''))
 for(const b of modal.querySelectorAll('[data-act^="openPlan:"]'))b.onclick=()=>{
  const c=cases[+b.dataset.act.split(':')[1]]
  preparePlan(c.sample,c.title)
 }
}
export async function showSources(sample){
 const rows=await api('labels/by-sample/'+sample)
 dialog('用例来源',rows.map(r=>`<section class="labelRule"><b>标注 v${r.version} · 片段 ${r.itemIndex+1}</b>
  <p>投递原声 ${r.startMs}–${r.endMs} ms</p>${link('labels/'+r.annotation+'/'+r.version+'~'+r.itemIndex,'回查原标注','ear','text')}</section>`).join('')||'<p>没有可回查的标注。</p>')
}
