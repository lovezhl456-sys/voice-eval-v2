import {app,api,modal,button,busy,dialog,esc,go,link,chip,toast,requestId} from '../ui.js'
import {engineChoices,description,ms} from './jobs.js'

export async function labelMaterials(picked,clear,openBatch=false){
 const ids=[...picked]
 if(!ids.length||ids.length>100)throw new Error('请勾选 1 至 100 个有权用于评测的原题')
 const before=app.revision
 const [plan,state]=await Promise.all([api('labels/materials/preview',ids),api('labels/prelabel?capabilities=true')])
 if(before!==app.revision)return
 if(JSON.stringify(ids)!==JSON.stringify([...picked]))throw new Error('原题选择已变化，请重新核对')
 const request=requestId(),total=plan.rows.length
 const name='基准原声 · '+new Date().toLocaleString('zh-CN',{hour12:false})
 dialog('将基准原声送去标注',`<form id="materialLabelForm">
  <p>手选 ${ids.length} 题，可新建 ${plan.count} 份标注，跳过 ${total-plan.count} 项。只用所选原题的输入声道，不添加配对题或替代录音。</p>
  <div class="materialAudioList" tabindex="0">${plan.rows.map(({clip:t,existing,reason})=>`<div>
    <span>${esc(t.suite)} · ${esc(t.number)} · 第 ${t.index+1} 段</span>
    <span>${esc(t.recording)} · ${esc(t.language)}${t.duration?' · '+ms(t.duration):''}</span>
    <span>${reason?chip(reason,'amber'):chip('可标注','green')} ${existing?link('labels/'+existing,'查看已有标注','ear','text'):''}</span>
   </div>`).join('')}</div>
  ${plan.count?`<div class="labGrid"><label>批次名称<input name="name" required maxlength="110" value="${esc(name)}"></label>
   <label>负责人<input name="assignee" required maxlength="60" placeholder="填写复核人或代号"></label>
    ${engineChoices(state.available,true)}<div class="materialScope">${chip('仅供评测','blue')} 禁止训练导出</div></div>
   <p id="materialEngine" class="small"></p>
   <p class="small">请确认所选原声已获评测授权。保留来源版本，不把题名、参考转写或判分规则交给预标引擎。</p>`:
   '<p>没有需要新建的录音。已建档的原声可直接打开继续复核。</p>'}
  <div class="buttons end">${button('close','返回选题')}${plan.count?'<button class="primary">创建标注批次</button>':''}</div>
 </form>`,'listen')
 if(!plan.count)return
 const form=modal.querySelector('#materialLabelForm'),f=form.elements
 f.engine.onchange=()=>{form.querySelector('#materialEngine').textContent=description(f.engine.value)}
 f.engine.onchange()
 form.onsubmit=e=>{
  e.preventDefault()
  if(form.inert)return
  const payload={ids,signature:plan.signature,assignee:f.assignee.value,name:f.name.value,engine:f.engine.value,requestId:request}
  busy(e.submitter,async()=>{
   form.inert=true
   try{
    const done=await api('labels/materials',payload)
    if(!form.isConnected)return
    const id=done.ids[0]||done.existing[0]
    clear();modal.close()
    go(openBatch||done.ids.length>1?'labels/batch/'+id:'labels/'+id)
    toast(done.ids.length?'已建档 '+done.ids.length+' 份，原题不变':'原声已建档，已打开对应标注')
   }finally{form.inert=false}
  })
 }
}
