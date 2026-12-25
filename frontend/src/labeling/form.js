import {$,esc,options,button,chip,api,busy,toast} from '../ui.js'
import {outcome} from '../quality/choice.js'
import {bindDraft} from '../shared/drafts.js'
import {intents,tails,status,moves,provenance} from './jobs.js'
import {reviewBy} from '../shared/label-rules.js'
import {reviewFlags,suggestions,bindSuggestions} from './assist.js'
import {wordText,pointSummary,pauseCard} from './suggestions.js'
import {previewCase} from './cases.js'
import {canRecognize,canConvert,caseSource} from './case-range.js'
import {transcriptCard} from './transcript/card.js'

const reviewStates={pending:'待审核',timing:'确认时序 · 可转用例',transcribed:'确认转写',approved:'完整审核通过',listened:'已复听',deferred:'待商议',excluded:'排除'}
const endpoints={startMs:'开始位置',endMs:'结束位置'}
const names=['startMs','endMs','text','words','notes','intent','tail','status','action','untilMs','task','suggestion','reviewBy']
const riskNotes=item=>item.risks?.length?
 `<details class="labelRisk"><summary>${item.risks.length} 个疑点</summary><div>${item.risks.map(r=>chip(esc(r),'amber')).join(' ')}</div></details>`:''
export function blank(doc){
 return {startMs:0,endMs:Math.min(2000,doc.durationMs),words:[],text:'',status:'pending',intent:'turn',tail:'unknown',notes:''}
}

export function renderForm(doc,context){
 const {index,old,listen}=context
 const original=doc.items[index],v=original||blank(doc),editable=!old
 const selected=Object.hasOwn(reviewStates,v.status)?v.status:'pending'
 const convertible=caseSource(doc)
 const assign=provenance(original)
 const validWords=(v.words||[]).filter(w=>Number.isInteger(w.start)&&Number.isInteger(w.end)&&w.end>w.start)
 const source=v.alignment==='anchor'?'字词起点来自识别器，右端是试听范围，请核准词尾。':v.alignment==='ctc'?'词时间来自本机声学对齐，请核对发音。':'只填写已定位的词，时间相对整条原声。'
 const timeValue=v.untilMs??''
 const initialMove=v.action||''
 const clipTitle=original?'片段 '+(index+1):'新增片段'
 const area=$('#labelEdit')
 area.innerHTML=`<form id="saveLabel" class="labelForm">
 <div class="spread labelFormHead"><h2>${clipTitle} ${original?chip(assign):''} ${original?chip(status[v.status]||'待核'):''}</h2>
 <div class="buttons">${button('clipPlay','复听区间','play','text')}${button('contextPlay','听前后文','ear','text')}
 ${original&&editable?button('auditSegment','盲审此段','ear','text'):''}
 ${original&&editable&&canRecognize(doc,v)?button('makeAsr','生成识别用例','arrow'):''}
 ${original&&editable&&canConvert(doc,v)?button('makeCase','生成评测用例','arrow','primary'):''}</div></div>
 <div class="labelBody">
 ${reviewFlags(original)}
 ${original?`<div class="labelHints"><span>${esc(pointSummary(doc.other?v:{...v,overlapMs:null}))}</span>${riskNotes(v)}
 ${v.suggestion?button('originalPredict','查看原建议',null,'text'):''}</div>`:''}
 ${suggestions(v,editable)}
 ${transcriptCard(v,editable)}
 ${editable&&v.pauses?.length?`<details class="labelPauses" open><summary>停顿候选 · ${v.pauses.length} 处</summary>${v.pauses.map(pauseCard).join('')}</details>`:''}
 ${context.adopted.map(x=>`<div class="qCallout">内部采纳 · ${x.field==='TAG'?esc(outcome[x.prediction.tag]):'边界 '+x.prediction.startMs+'–'+x.prediction.endMs+' ms'}　仅供检索与定位，未由人确认。</div>`).join('')}
 <fieldset ${old?'disabled':''}>
 <input type="hidden" name="task"><input type="hidden" name="suggestion">
 <div class="labelDecide"><div class="labelTimes">
 ${Object.entries(endpoints).map(([name,key])=>`<label>${key}（ms）<span><input required name="${name}" type="number" min="0" max="${doc.durationMs}" value="${v[name]}"><button data-act="takeTime:${name}" type="button" class="text" title="取播放位置" aria-label="${key}取播放位置">取当前</button></span></label>`).join('')}
 </div>
 <div class="labelFields"><label>话轮意图<select name="intent">${options(intents,v.intent)}</select></label>
 <label>句尾<select name="tail">${options(tails,v.tail)}</select></label>
 <label>助手应当<select name="action">${options({'':'待确认',...moves},initialMove)}</select></label></div></div>
 <label class="waitEnd" hidden>等待至（原声毫秒）<span><input type="number" name="untilMs" min="0" max="${doc.durationMs}" value="${timeValue}">${button('takeTime:untilMs','取播放位置',null,'text')}</span>
 <small>从片段结束到这个位置，助手不应开口。请保留后面的声音。</small></label>
 <label>转写<textarea name="text" rows="2" maxlength="4000" placeholder="时序评测只需确认事件，不要求填满转写和词时间">${esc(v.text)}</textarea></label>
 <details id="wordFields" ${!validWords.length&&!original?'open':''}><summary>逐词时间 · ${validWords.length} 个定位${(v.words||[]).length>validWords.length?' · 有缺失时间':''}</summary>
 <p>${source}</p>${editable?button('trimWords','仅保留片段内的词时间',null,'text'):''}<div class="buttons labelTokens">${validWords.map(w=>button('word:'+w.start+','+w.end,w.word,null,'ghost')).join('')}</div>
 <label>每行填写「开始毫秒 结束毫秒 词」<textarea rows="5" name="words" placeholder="0 210 您好">${esc(wordText(v))}</textarea></label></details>
 <details id="noteFields" ${v.notes?'open':''}><summary>复核意见与声学说明</summary>
 <textarea name="notes" aria-label="复核意见与声学说明" maxlength="1200" rows="2">${esc(v.notes)}</textarea></details>
 ${original&&editable?`<div class="buttons labelTrim">${button('splitSegment','按播放位置拆分',null,'text')}${index+1<doc.items.length?button('mergeSegment','合并下一段',null,'text'):''}</div>`:''}
 </fieldset></div>
 <fieldset class="labelActions" ${old?'disabled':''}>
 <div class="labelSave"><label>复核状态<select name="status">${options(convertible?reviewStates:{...reviewStates,timing:'确认时序'},selected)}</select></label>
 ${editable?`<label>本次复核<select name="reviewBy">${options(reviewBy,'manual')}</select></label>
 <button class="primary" value="save" title="Ctrl / ⌘ + 回车">校验并保存新版本</button><button class="secondary" value="next">保存并下一段</button>
 ${convertible?'<button value="preview" hidden>保存并转用例</button>':''}`:''}</div>
 <p id="purposeHint" class="small"></p>
 </fieldset></form>`
 const form=$('#saveLabel'),f=form.elements
 const values=()=>Object.fromEntries(new FormData(form))
 const update=()=>{
  const waiting=f.action.value==='WAIT'
  area.querySelector('.waitEnd').hidden=!waiting
  f.untilMs.required=waiting;f.untilMs.disabled=old||!waiting
  const lead=area.querySelector('[data-act="useLead"]')
  if(lead)lead.textContent=+f.startMs.value===v.leadMs?'恢复原起点':'提前起点'
  const confirm=area.querySelector('[value="preview"]')
  if(confirm)confirm.hidden=!['transcribed','timing'].includes(f.status.value)
  if(f.reviewBy)f.reviewBy.setCustomValidity(f.status.value==='approved'&&f.reviewBy.value!=='manual'?'完整审核需要本人逐项核对。':'')
  $('#purposeHint').textContent=old?'历史版本只读。切换到当前版本可继续修改。':({
   timing:convertible?'核对助手动作，保存后可转评测，无需逐词录入。':'训练材料不能转为评测用例。仅确认时序仍不能导出训练包。',
   approved:convertible?'完整审核要求核对转写和词时间。转用例还需选择并保存助手动作。':'非噪声片段需要完整转写和逐词时间。仅训练组获准后可导出。',
   transcribed:convertible?'确认原话后可以生成识别用例。时序和训练审核分别核对。':'只确认原话，训练导出仍需完整通过。'
  })[f.status.value]||'保留待核或排除状态，不会进入用例或训练包。'
 }
 const dirty=()=>Boolean(form.querySelector('.draftHint:not([hidden]),.draftConflict:disabled'))
 const set=(k,val)=>{
  f[k].value=val??''
  f[k].dispatchEvent(new Event('input',{bubbles:true}))
 }
 const refresh=()=>{update();listen.focus(+f.startMs.value,+f.endMs.value)}
 const fill=vals=>{for(const [k,val] of Object.entries(vals))set(k,val);refresh()}
 const draft=old?null:bindDraft(form,['label',doc.id,original?v.uid||index:'new'],names,{version:doc.version,refresh})
 update()
 function hook(k,fun){
  for(const b of area.querySelectorAll('button[data-act]')){
   const [key,arg]=b.dataset.act.split(':')
   if(key===k)b.onclick=()=>busy(b,()=>fun(arg))
  }
 }
 const bounds=()=>[+f.startMs.value,+f.endMs.value]
 const range=(a,b)=>listen.seek(Math.max(0,a),Math.min(doc.durationMs,b))
 bindSuggestions(v,doc.track,listen,hook,fill,f,toast)
 hook('clipPlay',()=>range(...bounds()))
 hook('contextPlay',()=>range(bounds()[0]-2000,bounds()[1]+1000))
 hook('word',pair=>listen.seek(...pair.split(',').map(Number),doc.track))
 hook('trimWords',()=>{
  const [a,b]=bounds()
  const lines=f.words.value.split('\n').filter(s=>s.trim())
  const keep=lines.filter(s=>{
   const [from,to]=s.trim().split(/\s+/)
   return +from>=a&&+to<=b&&+from<+to
  })
  if(lines.length===keep.length){toast('没有越界的逐词记录');return}
  if(window.confirm('要从当前草稿移除 '+(lines.length-keep.length)+' 条越界或格式异常的定位吗？转写和旧版保留。'))set('words',keep.join('\n'))
 })
 hook('takeTime',k=>set(k,listen.now()))
 hook('prefix',i=>range(v.pauses[i].start-3000,v.pauses[i].start))
 hook('after',i=>range(v.pauses[i].start-2000,v.pauses[i].end+1500))
 hook('gap',i=>{
  const g=v.pauses[i]
  if(doc.items.some(p=>p.action==='WAIT'&&p.endMs===g.start&&p.untilMs===g.end&&p.status==='timing')){
   context.existing(g.start,g.end);toast('已有相同等待点，已定位到该片段');return
  }
  context.add({startMs:v.startMs,endMs:g.start,intent:'turn',tail:'hold',action:'WAIT',untilMs:g.end,
    text:'',words:'',notes:'',status:'timing',task:v.suggestion,suggestion:v.suggestionIndex})
  toast('已填入独立等待点。原片段不变，请核对并保存。')
 })
 hook('originalPredict',()=>context.inspect(v.suggestion,v.suggestionIndex))
 hook('hearDifference',()=>listen.seek(v.textFromMs??v.startMs,v.endMs,doc.track))
 hook('alternateDraft',()=>{
  if(form.querySelector('.draftConflict:disabled'))throw new Error('请先处理旧草稿')
  if(dirty()&&!window.confirm('将替换草稿的转写并清空词时间，保留时序字段。继续吗？'))return
  fill({text:v.alternative,words:'',status:'pending',reviewBy:'assisted'})
  toast('已填入对照文字，词时间需重新核对。未修改助手动作和时序。')
 })
 function clean(){
  if(dirty())throw new Error('先保存或放弃当前草稿，以免使用旧标注')
 }
 hook('auditSegment',()=>{clean();context.audit()})
 hook('makeAsr',()=>{clean();return previewCase(doc,index,listen,true)})
 hook('makeCase',()=>{clean();return previewCase(doc,index,listen)})
 async function boundary(operation){
  clean()
  if(!window.confirm('调整后将生成待核的新版本，需重新核对转写和边界。原版仍可查看。'))return
  await api('labels/'+doc.id+'/boundary',{operation,index,version:doc.version,atMs:listen.now()})
  if(form.isConnected)context.saved(index)
 }
 hook('splitSegment',()=>boundary('split'));hook('mergeSegment',()=>boundary('merge'))
 listen.focus(...bounds())
 f.action.onchange=()=>{
  if(f.action.value==='WAIT'&&!f.untilMs.value){
   const point=v.pauses?.find(g=>g.start===+f.endMs.value)
   if(point)set('untilMs',point.end)
  }
  update()
 }
 form.onsubmit=e=>{
  e.preventDefault()
  if(!editable||form.inert||form.querySelector('.draftConflict:disabled'))return
  const next=e.submitter?.value==='next'
  const raw=values()
  busy(e.submitter,async()=>{
   const words=raw.words.split('\n').filter(s=>s.trim()).map(s=>{
    const [a,b,...rest]=s.trim().split(/\s+/)
    if(!Number.isInteger(+a)||!Number.isInteger(+b)||!rest.length)throw new Error('检查逐词时间格式')
    return {start:+a,end:+b,word:rest.join(' ')}
   })
   const {task,suggestion,action,untilMs,reviewBy,...item}=raw
   form.inert=true
   try{
    const saved=await api('labels/'+doc.id,{version:doc.version,index,task:task||null,suggestion:task?+suggestion:null,action,reviewBy,
     untilMs:action==='WAIT'?+untilMs:null,item:{...item,startMs:+raw.startMs,endMs:+raw.endMs,words}})
    draft.clear()
    toast(convertible&&raw.status==='timing'?'时序已确认，可生成评测用例':'已保存标注，旧版本可回查')
    if(form.isConnected)context.saved(next?index+1:index,e.submitter?.value==='preview'?{version:saved.version,asr:raw.status==='transcribed'}:null)
   }finally{form.inert=false}
  })
 }
 return {dirty,values,fill,form}
}
