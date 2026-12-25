import {$,options,dialog,api,requestId,busy,esc,modal,go,toast} from '../ui.js'
import {subjects} from './choice.js'

export const root='labels/quality/'
export const conditions={clear:'清晰',phone:'电话窄带',noisy:'有噪声',overlap:'多人重叠'}
export function profileFields(d={},required=false){
 return `<div class="qProfile">
  <label>录音条件<select name="quality" ${required?'required':''}>${options({'':'未登记',...conditions},d.quality||'')}</select></label>
  <label>场景<input name="scene" maxlength="60" value="${esc(d.scene)}" placeholder="例如 售后回访"></label>
  <label>同源代号（选填）<input name="speaker" maxlength="60" value="${esc(d.speaker)}" placeholder="相同客户请使用同一代号"></label>
 </div><p class="small">场景与录音条件一并填写。未登记时只做人工确认。同源代号用于合并统计，请勿填写真实姓名或号码。</p>`
}
export function profileValue(f){
 const value={quality:f.quality.value,scene:f.scene.value.trim(),speaker:f.speaker.value.trim()}
 if(!!value.quality!==!!value.scene||!value.quality&&value.speaker)throw new Error('请同时选择录音条件并填写场景')
 return value
}
export function editProfile(d){
 dialog('登记录音条件',`<form id="qualityProfile">
  <p>${esc(d.title)} · v${d.version}</p>${profileFields(d,true)}
  <p>更改将保存为新版本。如这份录音已入选留出或待抽检样本，该组策略将恢复人工审核。</p>
  <div class="buttons end"><button class="primary">保存新版本</button></div></form>`)
 const form=$('#qualityProfile')
 form.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   await api('labels/'+d.id+'/profile',{version:d.version,...profileValue(form.elements)})
   if(form.isConnected){modal.close();go('labels/'+d.id)}
  })
 }
}
export function newRound(records,index=null,after=()=>{}){
 if(!records.length||records.length>200)throw Error('请选 1 至 200 份录音')
 const single=index!=null
 const choices={...subjects}
 if(single)delete choices.GAP
 const entries=records.map(r=>({id:r.id,version:r.version,index}))
 const request=requestId()
 dialog(single?'本段独立盲审':'发起录音抽审',`<form id="newRound">
  <p>${single?esc(records[0].title)+' · 片段 '+(index+1):'已选 '+records.length+' 份录音。按同源组随机抽样，每组最多一个窗口。'}</p>
  <label>任务名称<input name="title" required maxlength="120" placeholder="如 售后回访 · 停顿复核"></label>
  <label>核对内容<select name="subject">${options(choices,'TURN')}</select></label>
  <div class="qPair" ${single?'hidden':''}><label>从哪些片段抽取<select name="stratum">${options({ANY:'全部可用',LOW:'低风险片段',RISK:'有疑点或短片段'},'ANY')}</select></label>
  <label>最多抽取多少组<input name="count" required type="number" min="1" max="${records.length}" value="${Math.min(20,records.length)}"></label></div>
  <div class="qCallout" id="roundHint"></div><p class="small">只抽取不超过 30 秒的片段。提交后生成两个独立入口，由不同人员分别复核。盲审不会自动修改标注。</p>
  <div class="buttons end"><button class="primary">生成盲审任务</button></div></form>`)
 const form=$('#newRound'),f=form.elements
 f.subject.onchange=()=>{
  const gap=f.subject.value==='GAP'
  f.stratum.disabled=gap
  if(gap)f.stratum.value='ANY'
  $('#roundHint').textContent=({TURN:'先听到判断点，保存初判后再听后文。两次判断分开记录。',
   TEXT:'两人分别听写原话，不显示机器转写。',BOUNDARY:'只给目标附近原声，双方独立标起止。超过 120 毫秒的差异需裁决。',
   TAG:'独立判断含数字、提问或其他表达。只用于内部检索。',GAP:'从无标注空隙和完全空白的原声中抽 0.1 至 5.1 秒，检查是否漏掉人声。'})[f.subject.value]
 }
 f.subject.onchange()
 form.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   const result=await api(root+'rounds',{title:f.title.value.trim(),subject:f.subject.value,stratum:f.stratum.value,
     count:single?1:+f.count.value,entries,requestId:request})
   if(!form.isConnected)return
   modal.close();after();toast('盲审任务已创建');go('labels/audit/'+result.id)
  })
 }
}
