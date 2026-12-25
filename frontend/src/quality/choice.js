// 这份独立表单不引入工作台的录音目录、模型结果或其他评审意见。
export const subjects={TURN:'话轮动作',TEXT:'转写',BOUNDARY:'语音边界',TAG:'检索标签',GAP:'未标区间查漏'}
export const outcome={WAIT:'继续听',REPLY:'可以接话',STOP:'停止播报',CONTINUE:'继续播报',
 RANGE:'标出语音范围',SPEECH:'有漏标语音',EMPTY:'没有语音',NONE:'无可辨语音',UNSURE:'无法确认',
 QUESTION:'提问',NUMBER:'含数字',OTHER:'其他表达',TEXT:'记录原话'}
const choices={TURN:['WAIT','REPLY','STOP','CONTINUE'],TEXT:['TEXT','NONE'],BOUNDARY:['RANGE','NONE'],
 GAP:['SPEECH','EMPTY'],TAG:['NUMBER','QUESTION','OTHER','NONE']}
export function formFields(subject,ms,judge=false){
 const hint={TURN:'根据当前听到的内容判断助手该做什么。',TEXT:'记录客户说的原话，不填写期望的回答。',
  BOUNDARY:'标出中间一段客户语音的起止。左右留白长度不固定。',GAP:'有语音时标出第一处需要补录的位置。',
  TAG:'先判断是否有明确数字，再区分提问和其他表达。只有可辨语音才选择标签。'}[subject]
 return `<p class="qPrompt">${hint}</p>
  <fieldset class="qAnswers"><legend>${judge?'裁决结果':'我的判断'}</legend>
   ${[...choices[subject],'UNSURE'].map(k=>`<label><input name="value" value="${k}" type="radio" required>${outcome[k]}</label>`).join('')}
  </fieldset>
  <div data-range hidden><div class="qPair">${[['startMs','起点'],['endMs','终点']].map(([key,label])=>`<label>${label}（本段 ms）
  <input type="number" name="${key}" min="0" max="${ms}" step="1"><button type="button" class="text" data-stamp="${key}">取播放位置</button></label>`).join('')}</div>
   <small>相对本段开头，范围 0 至 ${ms} ms。</small></div>
  <label data-text hidden>客户原话<textarea rows="3" name="text" maxlength="4000"></textarea></label>
  <label>${judge?'裁决依据（必填）':'判断依据（选填）'}<textarea name="note" rows="2" maxlength="600" ${judge?'required':''}></textarea></label>`
}
export function bindChoice(form,audio,offset=0){
 const f=form.elements
 const refresh=()=>{
  const range=['RANGE','SPEECH'].includes(f.value.value)
  form.querySelector('[data-range]').hidden=!range
  f.startMs.required=f.endMs.required=range
  f.text.required=f.value.value==='TEXT'
  form.querySelector('[data-text]').hidden=!f.text.required
 }
 form.addEventListener('change',refresh);refresh()
 for(const b of form.querySelectorAll('[data-stamp]'))b.onclick=()=>{
  const el=f[b.dataset.stamp]
  el.value=String(Math.min(+el.max,Math.max(0,Math.round(audio.currentTime*1000)-offset)))
  el.focus()
 }
 return ()=>({value:f.value.value,text:f.text.value.trim(),note:f.note.value.trim(),
  startMs:f.startMs.required?+f.startMs.value:null,endMs:f.endMs.required?+f.endMs.value:null})
}
