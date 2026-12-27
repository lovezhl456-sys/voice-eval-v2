import {app,main,$,esc,title,button,chip,link,options,api,apiFile,go,busy,toast,dialog,modal} from '../ui.js'
import {waveform} from '../shared/sound.js'
import {connect} from './listen.js'
import {renderForm} from './form.js'
import {inspectSuggestions,wordText} from './suggestions.js'
import {watch,ms,finished,splits,status,moves} from './jobs.js'
import {editProfile,newRound,conditions,root} from '../quality/forms.js'
import {outcome} from '../quality/choice.js'
import {showCases,previewCase} from './cases.js'
import {canConvert,canRecognize,caseSource} from './case-range.js'
import {needsText} from './transcript/card.js'
import {readReturn,returnCard,bindReturn} from './answer-return.js'

let lastId='',position=0,filter='all',pendingPreview=null
export async function editor(id,anchor,rev){
 const [ver,requested]=String(anchor||'0').split('~')
 const url='labels/'+id
 const applying=ver==='apply'&&requested
 const [result,jobs,history,cases,picks,advice,returning]=await Promise.all([api(url+'?version='+(Number(ver)||0)),api('labels/prelabel?capabilities=true'),api(url+'/prelabel'),api(url+'/cases'),api(root+'picks?annotation='+encodeURIComponent(id)),applying?api(root+'advice/'+requested+'?annotation='+encodeURIComponent(id)):null,
  ver==='answer'?readReturn(id,anchor):null])
 const active=()=>rev===app.revision
 if(!active())return
 const d=result.data,items=d.items,old=d.version!==result.versions[0].version
 const source=d.sourceCall
 const nearest=()=>items.reduce((best,p,i)=>Math.abs(p.endMs-source.atMs)<Math.abs(items[best].endMs-source.atMs)?i:best,0)
 if(id!==lastId){position=source&&items.length?nearest():0;filter='all';lastId=id}
 if(ver==='text'&&items.some(needsText)){position=items.findIndex(needsText);filter='text'}
 if(source&&items.length&&d.proposal&&!old&&position===0&&!anchor&&items.every(p=>p.machine))position=nearest()
 if(requested!==undefined){position=returning?returning.source.index:advice?Math.max(0,advice.task.index):Math.max(0,Number(requested)||0);filter='all'}
 position=Math.min(position,Math.max(0,items.length-1))
 const done=items.filter(finished).length
 const tracks=[{name:'客户',id:d.track},{name:'对侧',id:d.other}]
 main.innerHTML=title(d.title,d.batch+' · '+d.lang+' · '+(splits[d.split]||d.split)+' · '+(d.assignee||'未分配'),
  link('labels','标注库','back')+link('labels/quality','质检','ear') +(!old&&items.some(v=>canConvert(d,v))?link('labels/semantic/'+id,'语义标注与转题','annotate'):'')+(old?'':button('assignLabel','分配'))+(cases.length?button('priorCases','关联用例 · '+cases.length,'library'):'')+
  (d.allowed&&d.split==='train'?button('exportLabel','导出训练包','archive'):'') )+
  returnCard(d,returning)+`<section class="panel labelAudio" id="labelAudio"><div class="spread">
    <div class="labelRights">${chip(d.other?'同步双轨':'单轨')} ${ms(d.durationMs)} ${chip(d.allowed?'训练需审核':'禁止训练导出',d.allowed?'green':'amber')} <span class="small" title="${esc(d.rights)}">${esc(d.rights)}</span>${button('recordInfo','录音资料',null,'text')}</div>
    <select aria-label="标注版本" id="revisionPick">${options(Object.fromEntries(result.versions.map(v=>[v.version,'v'+v.version+(v.version===result.versions[0].version?' · 当前':' · 只读')])),String(d.version))}</select></div>
   ${waveform(tracks)}<div class="labelClip"><span id="clipStatus" aria-live="polite"></span>${button('stopLabelClip','停止试听',null,'text')}</div></section>
   ${source?`<section class="qCallout qSource"><div><b>${esc(source.kind)} · ${source.atMs} ms</b><p>原记录只用于定位，请按原声重新判断。</p></div><div class="buttons">${button('hearSource','听原位置','ear')+(old?'':button('draftSource','按位置起草','add'))+link('calls/'+source.run+'/'+source.turn,'回查原通话')}</div></section>`:''}
   ${advice?`<section class="qCallout qSource"><div><b>复核意见 · ${esc(outcome[advice.decision.value])}</b><p>${esc(advice.decision.text||advice.decision.note)}　仅填入草稿，确认后再保存。</p></div>${button('applyReview','将意见填入草稿','check')}</section>`:''}
   <div class="labelShelf">
    <section class="labelJobBar" id="predictionBar"></section>
    <div class="buttons">${old?'':button('profileDoc','录音条件',null,'text')+button('sampleDoc','本录音抽审','ear','text')}${button('shortcuts','快捷键',null,'text')}</div>
   </div>
   <div class="labelDesk annotationDesk">
    <section class="panel labelQueue">
     <div class="spread"><h2>片段 · ${items.length}</h2>${old?'':button('newSegment','新增','add','text')}</div>
     <div class="meter"><i style="width:${100*done/(items.length||1)}%"></i></div>
     <div class="spread"><span class="small">已处理 ${done} / ${items.length}</span>
      <select id="segmentFilter" aria-label="筛选片段">${options({all:'全部片段',pending:'未处理',risk:'有疑点',text:'转写分歧',pause:'含停顿',...(caseSource(d)?{ready:'可转用例'}:{}),...(picks.some(p=>p.version===d.version)?{internal:'内部已采纳'}:{}),done:'已处理'},filter)}</select></div>
     <div class="scrollRows" id="segments"></div>
    </section>
    <section class="panel pad" id="labelEmpty" hidden>
     <h2>当前筛选没有片段</h2><p id="retainedSegment" role="status"></p>
     ${button('backToCurrent','清除筛选并返回当前片段','back')}
    </section>
    <section class="panel pad" id="labelEdit"></section></div>`
 const listen=connect(d)
 let editing=null
 const reload=()=>go(url)
 const dirty=()=>!!editing?.dirty()
 const matches=(v)=>filter==='all'||filter==='pending'&&!finished(v)||filter==='done'&&finished(v)||
   filter==='internal'&&picks.some(p=>p.version===d.version&&p.itemIndex===items.indexOf(v))||
   filter==='risk'&&v.risks?.length||filter==='pause'&&v.pauses?.length||filter==='text'&&needsText(v)||
   filter==='ready'&&(canConvert(d,v)||canRecognize(d,v))
 function renderQueue(){
  const container=$('#segments'),scroll=container.scrollTop
  const listing=items.map((v,i)=>({v,i})).filter(({v})=>matches(v))
  container.innerHTML=listing.map(({v,i})=>`<button type="button" class="segment ${position===i?'selected':''}" data-act="segment:${i}" aria-pressed="${position===i}">
   <b>${i+1}　${ms(v.startMs)} – ${ms(v.endMs)}</b><span>${esc(v.text||moves[v.action]||'无转写')}</span>
   <small>${esc(status[v.status]||v.status)}${needsText(v)?' · 转写分歧':''}${v.cue&&!v.action?' · '+(v.cue==='STOP'?'疑似打断':'疑似附和'):''}${v.leadMs!=null?' · 核对开头':''}${v.risks?.length?' · '+v.risks.length+' 个疑点':''}${v.pauses?.length?' · '+v.pauses.length+' 处停顿':''}</small></button>`).join('')||
   '<p class="small">'+(items.length?'没有符合条件的片段。':'预标完成后将在此列出。也可以手工添加。')+'</p>'
  container.scrollTop=scroll
  for(const el of container.querySelectorAll('[data-act]'))el.onclick=()=>select(+el.dataset.act.split(':')[1],true)
 }
 function mark(focus){
  const box=$('#segments')
  let target
  for(const el of box.querySelectorAll('.segment')){
   const yes=el.dataset.act==='segment:'+position
   el.classList.toggle('selected',yes);el.setAttribute('aria-pressed',String(yes))
   if(yes)target=el
  }
  // 暂时隐藏旧表单，清空筛选后保留选中位置和未保存的输入。
  const returning=!$('#labelEmpty').hidden
  const outside=!!items[position]&&!target
  $('#labelEdit').hidden=outside
  $('#labelEmpty').hidden=!outside
  if(outside){
   listen.stop()
   $('#retainedSegment').textContent='已保留片段 '+(position+1)+' 的位置和表单内容。'
  }
  if(target){
   const a=target.getBoundingClientRect(),b=box.getBoundingClientRect()
   if(a.top<b.top)box.scrollTop+=a.top-b.top
   if(a.bottom>b.bottom)box.scrollTop+=a.bottom-b.bottom
   if(focus)target.focus({preventScroll:true})
   if(returning&&target.getBoundingClientRect().bottom>innerHeight){
    main.querySelector('.labelDesk').scrollIntoView({block:'start',behavior:'instant'})
   }
  }
 }
 function saved(i,preview){
  if(i>position){
   const next=items.findIndex((v,k)=>k>position&&matches(v))
   if(next<0){toast('已保存，已到当前列表末尾');i=position}else i=next
  }
  position=Math.min(i,items.length)
  pendingPreview=preview?{...preview,id,index:position}:null
  if(filter!=='all')filter='all'
  reload()
 }
 function select(i,focus=false){
  listen.stop()
  position=i;mark(focus)
  const adopted=picks.filter(p=>p.version===d.version&&p.itemIndex===i)
  editing=renderForm(d,{index:i,old,listen,saved,add,inspect,adopted,audit:()=>newRound([d],i),existing:(start,end)=>{
   filter='all';$('#segmentFilter').value=filter;renderQueue()
   select(items.findIndex(p=>p.action==='WAIT'&&p.endMs===start&&p.untilMs===end&&p.status==='timing'))
  }})
 }
 function add(fields){
  if(old)return false
  if(position===items.length&&!fields)return
  select(items.length)
  if(fields){
   if(editing.form.querySelector('.draftConflict:disabled')){toast('请先核对未提交的片段草稿');return false}
   if(dirty()&&!window.confirm('已有新片段草稿，要替换吗？'))return false
   editing.fill(fields)
  }
  return true
 }
 function use(p,type,task,suggestion){
  const fields={task,suggestion,status:'pending',reviewBy:'assisted'}
  const whole=type==='all'||type==='append'
  if(type!=='text')Object.assign(fields,{action:'',untilMs:''})
  if(whole||type==='time')Object.assign(fields,{startMs:p.startMs,endMs:p.endMs})
  if(whole||type==='meaning')Object.assign(fields,{intent:p.intent,tail:p.tail})
  if(whole||type==='text'){
   const bounds=whole?p:editing.values()
   const words=(p.words||[]).filter(w=>w.start>=+bounds.startMs&&w.end<=+bounds.endMs)
   Object.assign(fields,{text:p.text,words:wordText({words})})
  }
  if(type==='append')return add(fields)
  editing.fill(fields)
  return true
 }
 function inspect(key,initial){
  const task=typeof key==='string'?history.find(x=>x.id===key)||{id:key,baseVersion:'—'}:key
  return inspectSuggestions(d,task,{listen,active,old,dirty,use,get index(){return position},
   values:()=>old||editing.form.querySelector('.draftConflict:disabled')?items[position]||{}:editing.values(),
   blocked:()=>!!editing.form.querySelector('.draftConflict:disabled'),
   select:i=>{filter='all';$('#segmentFilter').value=filter;renderQueue();select(i)}},initial)
 }
 renderQueue();select(position)
 if(pendingPreview){
  const intent=pendingPreview
  pendingPreview=null
  if(intent.id===id&&!old&&d.version===intent.version&&position===intent.index){
   await busy(null,()=>previewCase(d,position,listen,intent.asr))
   if(!active())return
  }else if(intent.id===id)toast('标注又有更新，请重新核对要转用例的片段')
 }
 watch(d,history,jobs.available,rev,{old,dirty,inspect,reload})
 $('#segmentFilter').onchange=e=>{
  filter=e.target.value;renderQueue()
  if(items[position]&&!matches(items[position])){
   const i=items.findIndex(matches)
   if(i>=0){select(i);return}
  }
  mark(false)
 }
 $('#revisionPick').onchange=e=>go(url+'/'+e.target.value)
 const on=(k,cb)=>{const b=main.querySelector('[data-act="'+k+'"]');if(b)b.onclick=()=>busy(b,cb)}
 on('recordInfo',()=>dialog('录音资料',`<section class="labelRule"><b>${esc(d.title)}</b>
  <p>${esc(d.batch)} · ${esc(d.lang)} · ${ms(d.durationMs)} · ${esc(d.assignee||'未分配')}</p>
  <p>${esc(d.rights)}</p>
  ${d.sourceMaterial?`<p>公开基准　${esc(d.sourceMaterial.suite)} · ${esc(d.sourceMaterial.number)} · 输入 ${d.sourceMaterial.index+1}</p>
  <p>版本 ${esc(d.sourceMaterial.revision)}　原题编号 ${esc(d.sourceMaterial.id)}</p>
  <p>音轨摘要 ${esc(d.sourceMaterial.hash)}</p>`:''}
  <p>${d.quality?esc((conditions[d.quality]||d.quality)+' · '+d.scene+(d.speaker?' · 同源 '+d.speaker:'')):'未登记录音条件'}</p>
  <p>${esc(splits[d.split]||d.split)} · ${d.allowed?'训练导出需完整审核':'禁止训练导出'}</p></section>`))
 on('shortcuts',()=>dialog('标注快捷键',`<div class="labelKeys">
  <p><kbd>Alt / ⌥ ＋ ↑ 或 ↓</kbd>依照筛选切换片段</p>
  <p><kbd>Alt / ⌥ ＋ P</kbd>复听选中区间</p>
  <p><kbd>Esc</kbd>停止试听</p>
  <p><kbd>Ctrl / ⌘ ＋ 回车</kbd>校验并保存当前版本</p>
  <p>切换片段会在当前标签页保留草稿。完成后请保存。版本变化时需要重新核对。</p></div>`))
 document.addEventListener('keydown',e=>{
  if(!active()||modal.open||e.isComposing||e.repeat||main.inert||e.defaultPrevented||editing.form.inert)return
  if(e.code==='Escape'){listen.stop();listen.audio.pause();return}
  if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&['ArrowUp','ArrowDown'].includes(e.code)){
   e.preventDefault()
   const rows=Array.from($('#segments').querySelectorAll('.segment'))
   const current=rows.findIndex(el=>el.classList.contains('selected'))
   const next=current+(e.code==='ArrowUp'?-1:1)
   if(rows[next])rows[next].click()
   else toast(next<0?'已到第一个片段':'已到最后一个片段')
   return
  }
  if($('#labelEdit').hidden||editing.form.querySelector('.draftConflict:disabled'))return
  if(e.altKey&&e.code==='KeyP'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();editing.form.querySelector('[data-act="clipPlay"]').click()}
  if(!old&&(e.metaKey||e.ctrlKey)&&e.code==='Enter'&&!e.shiftKey&&!e.altKey){
   e.preventDefault()
   editing.form.querySelector('[value="save"]').click()
  }
 },{signal:listen.signal})
 on('sampleDoc',()=>newRound([d]))
 bindReturn(d,returning,{on,listen,active,select:i=>{
  filter='all';$('#segmentFilter').value=filter;renderQueue()
  if(i!==position)select(i)
  else mark(false)
  return editing
 }})
 on('profileDoc',()=>editProfile(d))
 on('draftSource',()=>{
  const to=Math.min(d.durationMs,source.atMs||2000)
  add({startMs:Math.max(0,to-3000),endMs:to,action:'',tail:'unknown',intent:'unknown',status:'pending',notes:'按复听位置起草，请重新核对时间及动作'})
 })
 on('hearSource',()=>{
  if(items.length){filter='all';$('#segmentFilter').value=filter;renderQueue();select(nearest())}
  return listen.seek(Math.max(0,source.atMs-3000),Math.min(d.durationMs,source.atMs+2200))
 })
 on('applyReview',()=>{
  if(dirty())throw Error('请先保存或放弃当前草稿')
  const {task:t,decision:v,subject}=advice
  const fields={status:'pending',notes:v.note||'来自独立复核'}
  if(subject==='TURN')Object.assign(fields,{action:v.value,untilMs:v.value==='WAIT'?items[t.index]?.untilMs||'':''})
  if(subject==='TEXT')Object.assign(fields,{text:v.text,words:''})
  if(v.startMs!=null)Object.assign(fields,{startMs:v.startMs,endMs:v.endMs,words:''})
  if(subject==='GAP'&&v.value==='SPEECH')add(fields)
  else if(t.index>=0){
   if(v.value==='NONE')fields.status='deferred'
   filter='all';$('#segmentFilter').value=filter;renderQueue();select(t.index)
   if(dirty())throw Error('目标片段已有草稿，请先处理')
   editing.fill(fields)
  }
 })
 on('assignLabel',async()=>{
  const assignee=window.prompt('将这份录音分配给谁？',d.assignee)
  if(assignee){await api(url,{version:d.version,assignee});if(active())reload()}
 })
 on('exportLabel',()=>apiFile(url+'/export?version='+d.version,'training-v'+d.version+'.zip'))
 on('backToCurrent',()=>{
  filter='all';$('#segmentFilter').value=filter;renderQueue();mark(true)
 })
 on('newSegment',()=>add())
 on('stopLabelClip',()=>{listen.stop();listen.audio.pause()})
 on('priorCases',()=>showCases(d,cases))
}
