import {app,dialog,modal,watchDialog,busy,toast} from '../../ui.js'
import {btn,field,check,choose,esc,post,note} from '../common.js'
import {isCurrent} from '../../workspace/index.js'

export function material(ctx,mode,index,attach){
 const step=ctx.data.form.steps[index]
 const choices={'':'选择自行上传的用例'}
 if(mode==='reuse')for(const s of app.samples.filter(x=>x.source==='USER'&&!x.fromLabel))
  s.spec.clips.forEach((_,i)=>choices[s.id+'/'+i]=s.title+' · 第 '+(i+1)+' 段')
 if(mode==='synthesize'&&!step.text.trim())throw Error('请先填写本句计划文案')
 const action={upload:'上传 WAV',reuse:'复用已有录音',synthesize:'合成录音'}[mode]
 const text=step.text
 dialog(action,'<form id="pMaterial">'+(mode==='upload'?field('title','素材名称',text.slice(0,36)||'第 '+(index+1)+' 句','required maxlength="120"')+
 '<label>单声道或双声道 PCM16 WAV<input type="file" accept=".wav,audio/wav" name="file" required></label>':
 mode==='reuse'?choose('sample','用例主叫素材',choices,''):
 field('voice','音色','default','required maxlength="60"')+field('speed','语速',1,'type="number" min="0.5" max="2" step="0.05" required')+
 note('只向已配置的合成服务提交本句、音色和语速。执行时不会再次合成。'))+
 '<p>对应文案　'+esc(text||'未填写，仅使用原声')+'</p>'+check('rights',mode==='synthesize'?'同意提交上述文字并确认有权合成、拨测和留档':'已核对文案与录音，有权用于拨测和留档')+
 '<div class="buttons end"><button class="primary">确认'+action+'</button></div></form>')
 const visible=watchDialog()
 modal.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const form=new FormData(e.target)
  busy(e.submitter,async()=>{
   if(!form.has('rights'))throw Error('请确认素材授权')
   let clip
   if(mode==='upload'){
    form.set('rights','true');form.set('text',text)
    clip=await post('clips',form)
   }else if(mode==='reuse'){
    const [sampleId,n]=form.get('sample').split('/')
    if(!sampleId)throw Error('请选择已有素材')
    clip=await post('clips/import',{sampleId,index:+n,text,rights:true})
   }else clip=await post('flows/synthesize',{text,voice:form.get('voice'),speed:+form.get('speed'),consent:true})
   if(!ctx.alive()||!visible()||step.text!==text)return
   attach(clip,index);modal.close();toast('已绑定录音，锁定前请完整试听')
  })
 }
}
export async function suggestions(ctx){
 const goal=ctx.body.querySelector('[name=goal]').value
 if(!goal.trim())throw Error('请描述要测试的话术')
 const consent=ctx.body.querySelector('[name=consent]')
 if(!consent.checked)throw Error('请确认本次起草的文字提交范围')
 consent.checked=false
 const result=await post('flows/draft',{goal,consent:true})
 if(!ctx.alive()||ctx.data.goal!==goal)return
 dialog('选择要采用的话术','<div id="pSuggest">'+note('只增加选中的文案与停顿。采用后仍需选择或生成录音。')+
 check('title','采用标题　'+result.title,!ctx.data.form.title)+
 result.steps.map((step,i)=>check('step'+i,'停顿 '+step.gapMs+' ms　'+step.text,true)).join('')+
 (result.observation?check('observe','采用观察说明　'+result.observation):'')+
 '<div class="buttons end"><button class="primary" data-accept>采用所选</button></div></div>')
 modal.querySelector('[data-accept]').onclick=()=>{
  if(!isCurrent(ctx.tab,ctx.rev))return
  const f=ctx.data.form,marked=key=>modal.querySelector('[name='+key+']')?.checked
  const selected=result.steps.filter((_,i)=>marked('step'+i))
  const clean=f.steps.length===1&&!f.steps[0].clipId&&!f.steps[0].text
  if((clean?0:f.steps.length)+selected.length>32){toast('最多 32 段，请减少选择');return}
  if(marked('title'))f.title=result.title
  if(marked('observe'))f.observation=result.observation
  if(clean&&selected.length)f.steps=[]
  f.steps.push(...selected.map(({gapMs,text})=>({gapMs,text,clipId:''})))
  ctx.changed();modal.close()
 }
}
