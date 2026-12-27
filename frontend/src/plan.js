import {app,$,main,modal,actions,esc,title,link,button,empty,chip,options,dialog,toast,go,save,draft,api,submitTask,busy,modes,routes,connectors,requestId,reset} from './ui.js'
import {openRecipes,saveRecipeButton} from './tasks/recipes.js'
import {selected} from './library.js'
import {changeSummary,includeTarget,updateVersions,versionOrder} from './shared/versions.js'
import {ruleNote} from './shared/label-rules.js'
import {mountSelection} from './shared/selection.js'
import {holdoutNote} from './shared/holdout.js'
import {localButton,localOnly,localHint,localReason} from './shared/local-asr.js'

import {planCoverage,planFigures} from './planning/coverage.js'
import {totals} from './planning/scope.js'
import {summarizeChange} from './planning/selection-change.js'

let coverage
export function plan(){
 const inbound=draft.mode==='INBOUND'
 const retry=draft.selection && draft.selection.job!==draft.basis
 const locked=!!draft.basis||!!retry
 const samples=selected()
 const recognition=samples.length>0&&samples.every(s=>s.labelScope==='ASR')
 const sampleCount=inbound?1:samples.length
 const list=app.targets.filter(t=>draft.targets.includes(t.id)||(!retry&&t.enabled))
 const blocked=new Map()
 const lost=draft.targets.filter(id=>!list.some(t=>t.id===id))
 const missing=draft.samples.length-samples.length
 if(lost.length||missing){
  main.innerHTML=empty('原计划的范围已变化',[
   missing?'原选题 '+draft.samples.length+' 题，目前可用 '+samples.length+' 题':'',
   lost.length?'缺少版本列 '+lost.map(id=>String.fromCharCode(65+draft.targets.indexOf(id))).join('、'):''
  ].filter(Boolean).join('。')+'。已保留原计划并暂停预检，请核对权限、题库及版本。',button('retry','重新核对','repeat')+
   (!locked&&!inbound&&!missing&&lost.length?button('dropMissingTargets','只移除缺失版本'):'')+
   (!locked&&!inbound?link('library','重新选题','library'):'')+button('clearDraft','新建空白计划','add'))
  return
 }
 const groups=app.sets.filter(g=>!g.paused&&g.samples.every(id=>app.samples.some(s=>s.id===id)))
 const labeled=samples.filter(s=>s.fromLabel)
 const tags=samples.slice(0,4).map(s=>chip((s.originalNo?'#'+s.originalNo+' ':'')+s.title)).join('')
 const path=inbound?{INBOUND:'接听一次电话'}:{DIRECT:'直接回放',PHONE:'SIP / RTP · PCMU',PCMA:'SIP / RTP · PCMA'}
 const sampleHtml=inbound?'<p>接听分机 '+app.phone.extension+' 的下一通电话。任务开始后 60 秒内拨入，最长通话 180 秒。</p>':
   !samples.length?'<p>选择一段或多段录音，再勾选要测试的版本。</p><div class="buttons">'+link('library/import','导入录音','upload','primary')+link('library/batch','批量导入','library')+link('library','从用例库选择','library')+'</div>':
   '<div class="tags">'+tags+(samples.length>4?chip('另 '+(samples.length-4)+' 题'):'')+'</div><p>已选 '+samples.length+' 题 · 原声共 '+(samples.reduce((a,s)=>a+s.spec.durationMs,0)/1000).toFixed(1)+' 秒</p>'
 main.innerHTML=title(inbound?'新建接听任务':retry?'按原版本与轮次补跑':locked?'用相同录音复测':'新建评测',
   retry?'仅执行已勾选项，其他通话沿用原结果。':locked?'直接引用上一批的结果，只执行新版本。':'单个版本会保存为基线。最多选择 5 个版本，以首个为对照逐题比较。',
   (locked||inbound)?button('clearDraft','另建评测','add'):button('clearDraft','新建空白计划','add')+openRecipes()+link('phone','电话接入','phone'))+
 '<div class="plan"><div><section class="panel pad"><div class="spread"><h2>1　'+(inbound?'接听设置':'选择录音')+'</h2>'+
 (samples.length&&!locked&&!inbound?link('library','更换录音',null,'text'):'')+'</div>'+sampleHtml+
 (!inbound&&samples.length?'<div id="planSelection"></div><div id="planMatrix"></div>':'')+
 (!inbound&&labeled.length?'<p class="hint">含 '+labeled.length+' 道标注用例。只投递客户声道，按已确认的时序或识别参考判分。请选可边听边答的系统，整段 WAV 不适用。</p>':'')+
 (!inbound&&!locked&&groups.length?'<div class="preset"><b>快捷选题</b>'+groups.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':'')+
 '<label>评测方式<select id="mode" '+(locked||inbound?'disabled':'')+'>'+options(path,draft.mode)+'</select></label>'+
 (['PHONE','PCMA'].includes(draft.mode)?'<p class="hint">内置系统经本机 SIP 和双向 RTP 回环。选择 SIP 测试分机才会呼叫已登记的对端。</p>':'')+
 '</section><section class="panel pad"><div class="spread"><h2>2　选择被测系统</h2><div class="buttons">'+(retry?'':(recognition?localButton():'')+button('addTarget','接入系统','add','text'))+'</div></div>'+
 (recognition&&app.localRecognition?'<p class="small">'+localHint+'</p>':'')+
 (locked?'<p class="hint">'+(retry?'只补跑原任务的指定通话。':'本次基线 A 使用原任务的 '+esc(draft.basisSlot)+' 版。')+link('report/'+(retry?draft.selection.job:draft.basis),retry?'查看原任务':'查看基线','arrow','text')+'</p>':'')+
 (list.length?'<div class="stack" id="systemChoice">'+list.map(t=>{
   let reason=!t.enabled?'此版本已停用，请取消勾选或重新启用':inbound&&!t.modes.includes('LIVE')?'不支持实时接听，请选择交互型系统':
    localOnly(t)?localReason(samples,draft.mode):
    !inbound&&t.kind==='WAV'&&labeled.length?'整段 WAV 接口不支持标注题，请换用支持该判据的系统':
    !inbound&&t.kind==='WAV'&&draft.mode!=='DIRECT'?'整段接口需切换到直接回放':
    !inbound&&t.kind==='SIP'&&draft.mode==='DIRECT'?'请切换到 SIP / RTP 回放':
    !inbound&&samples.some(s=>!t.modes.includes(s.mode))?'不支持当前录音方式，请更换为单轮录音或选择交互型系统':''
   if(reason)blocked.set(t.id,reason)
   return '<label class="pick '+(reason?'disabled':'')+'"><input type="checkbox" value="'+t.id+'" '+(retry?'checked disabled':draft.targets.includes(t.id)?'checked':reason?'disabled':'')+'><span><b>'+esc(t.name)+' · '+esc(t.revision)+'</b><p>'+connectors[t.kind]+' · '+(localOnly(t)?'直接回放 · 仅识别题':t.kind==='WAV'?'单轮批量回放':'单轮、多轮、插话与批量回放')+'</p>'+(reason?'<small>'+reason+'</small>':'')+'</span><span data-role="'+t.id+'"></span></label>'
  }).join('')+'</div>':'<p>还没有已启用的语音系统。可用本机回声先验证录音和时序。</p>'+button('addTarget:ECHO','添加本机回声','target'))+
 '<div id="planVersions"></div></section></div><section class="panel pad summary cvSummary"><h2>3　提交计划</h2><label>评测名称<input id="jobName" maxlength="150" placeholder="例如 售后打断策略复测" value="'+esc(draft.title)+'"></label>'+
 (!inbound?'<label>'+(draft.selection?'原计划遍数（本次只执行选中项）':'每题重复次数')+'<input id="repeats" type="number" min="1" max="10" value="'+draft.repeats+'" '+(locked?'disabled':'')+'></label>':'')+
 '<div id="count"></div>'+(locked||inbound?'':saveRecipeButton())+'<button id="preview" class="primary block" data-act="preview">预检并确认</button><p class="small">提交后由后端独立执行，离开页面不会停止任务。</p></section></div>'
 if($('#planSelection'))mountSelection($('#planSelection'),samples)
 coverage=planCoverage(draft,samples,()=>{
  const preview=$('#preview')
  const wasDisabled=preview.disabled
  const first=$('#count :focus')?.dataset.first
  update()
  if(wasDisabled)preview.disabled=true
  if(first!=null)$('#count [data-first="'+first+'"]')?.focus({preventScroll:true})
 })
 $('#mode').onchange=e=>{draft.mode=e.target.value;save();plan();$('#mode').focus({preventScroll:true})}
 $('#jobName').oninput=e=>{draft.title=e.target.value;save()}
 if($('#repeats'))$('#repeats').oninput=e=>{draft.repeats=Number(e.target.value);update()}
 function update(){
  const n=draft.targets.length
  document.querySelectorAll('[data-role]').forEach(el=>{
   const position=draft.targets.indexOf(el.dataset.role)
   el.innerHTML=position<0?'':chip(draft.basis?'候选 B':position===0?(inbound?'接听':'基线 A'):'候选 '+String.fromCharCode(65+position),'green')
  })
  const targets=draft.targets.map(id=>list.find(t=>t.id===id))
  const {fresh}=totals(draft,targets,coverage.details())
  const total=fresh??(sampleCount*n*draft.repeats)
  const valid=Number.isInteger(draft.repeats)&&draft.repeats>=1&&draft.repeats<=10
  const math=draft.selection?'按指定版本、用例和轮次执行':inbound?'自然来电只记录实际对话':
   draft.basis?'仅执行候选版本，沿用原始题次':sampleCount+' 题 × '+n+' 版本 × '+draft.repeats+' 遍'
  const figures=coverage.draw(targets)
  $('#count').innerHTML=valid?'<p>'+math+'</p>'+figures:'<p class="warn">请输入 1 至 10 的整数遍数。</p>'
  const invalid=draft.targets.flatMap((id,i)=>blocked.has(id)?[String.fromCharCode(65+i)+' 版 · '+blocked.get(id)]:[])
  const change=summarizeChange(app.previousSet,draft,app.targets)
  if(change)$('#count').insertAdjacentHTML('beforeend','<p class="hint" id="setChange">'+esc(change)+'</p>')
  const limit=total>2000||sampleCount>400
  if(limit)$('#count').insertAdjacentHTML('beforeend','<p class="warn">每批最多 400 题、2,000 通，请减少选题、版本或重复次数。</p>')
  $('#count').insertAdjacentHTML('beforeend',versionOrder()+changeSummary()+(invalid.length?'<p class="warn" id="setConflict">'+invalid.map(esc).join('<br>')+'。保留原选择，请调整后重新预检。</p>':!n?'<p class="small">请选择被测系统后预检。</p>':''))
  $('#preview').disabled=limit||invalid.length>0||!total||!Number.isInteger(draft.repeats)||draft.repeats>10||draft.repeats<1
  const savePlan=$('[data-act=saveRecipe]')
  if(savePlan)savePlan.disabled=$('#preview').disabled
  save()
 }
 $('#count').onclick=e=>{
  const picked=e.target.closest('[data-first]')
  if(!picked||locked||inbound)return
  const index=Number(picked.dataset.first),ids=[...draft.targets]
  const [chosen]=ids.splice(index,1)
  if(!chosen)return
  updateVersions([chosen,...ids])
  update()
  $('#count [data-first]')?.focus({preventScroll:true})
  toast('已将所选版本设为基线 A')
 }
 if($('#systemChoice'))$('#systemChoice').onchange=e=>{
  const c=e.target
  if(c.checked && draft.targets.length>=(inbound||locked?1:5)){
   c.checked=false
   includeTarget(list.find(t=>t.id===c.value));return
  }
  updateVersions(c.checked?[...draft.targets,c.value]:draft.targets.filter(id=>id!==c.value))
  if(blocked.has(c.value))c.disabled=true
  update()
 }
 update()
}
actions.dropMissingTargets=()=>{
 if(draft.basis||draft.selection||draft.mode==='INBOUND')return
 const available=new Set(app.targets.map(t=>t.id))
 updateVersions(draft.targets.filter(id=>available.has(id)))
 plan()
}
actions.clearDraft=()=>{
 if((draft.samples.length||draft.targets.length||draft.title||draft.mode!=='DIRECT'||draft.repeats!==1)&&
  !confirm('新建空白计划将清空选题、名称、版本、线路、遍数和基线引用。继续吗？'))return
 reset();go('new')
}
function versionRole(plan,i){
 if(plan.mode==='INBOUND')return '接听 · '
 if(plan.basis)return '候选 B · '
 return i?'候选 '+String.fromCharCode(65+i)+' · ':'基线 A · '
}
actions.preview=async()=>{
 const input={...draft,targets:[...draft.targets],samples:[...draft.samples],title:draft.title.trim()||routes[draft.mode]+' · '+(draft.mode==='INBOUND'?'接听':draft.samples.length+' 题')}
 if(!draft.targets.length)throw new Error('请先选择一个系统')
 const before=JSON.stringify(draft),rev=app.revision
 const current=coverage
 const [p]=await Promise.all([api('preflight',input),current.ready])
 if(current!==coverage)return
 if(rev!==app.revision)return
 if(before!==JSON.stringify(draft))throw new Error('选题或版本已变，请重新预检')
 const request=requestId()
 const labels=draft.targets.map(key=>app.targets.find(t=>t.id===key))
 const references=p.steps.filter(s=>s.reuse).length+(p.basis?p.steps.length:0)
 dialog('确认评测计划','<form id="confirm"><div class="hint"><b>'+esc(p.title)+'</b><p>'+routes[p.mode]+' · '+p.total+' 通 · 引用原记录 '+references+' 通</p></div>'+
 planFigures(p,labels,coverage.details())+changeSummary()+ruleNote(p.rules,p.samples)+holdoutNote(p.cohort,true)+
 (labels.some(localOnly)?'<p class="small">'+localHint+'</p>':'')+
 (p.basis?'<p>跨批对照。基线 A 引用原任务的 '+esc(p.basisSlot)+' 版 '+p.steps.length+' 通，保留其历史记录。</p>':'')+
 (p.selection?'<details open><summary>本次执行明细</summary><div class="scrollRows">'+p.steps.filter(s=>!s.reuse).map(s=>'<p>'+esc(app.samples.find(x=>x.id===s.sample)?.title)+' · '+s.slot+' · 第 '+s.round+' 遍</p>').join('')+'</div></details>':'')+
 labels.map((t,i)=>'<p><strong>'+versionRole(p,i)+esc(t.name+' · '+t.revision)+'</strong>　'+connectors[t.kind]+'</p>').join('')+
 (!p.external?(p.disclosure||[]).map(d=>'<p>'+esc(d)+'</p>').join(''):'')+
 (p.external?'<h3>数据与费用授权</h3>'+p.disclosure.map(d=>'<p>'+esc(d)+'</p>').join('')+
 '<label>本批预算上限（美元）<input required type="number" min="'+p.estimate+'" max="10000" step="0.000001" name="budget" value="'+p.estimate+'"></label>'+
 '<p class="small">按单通上限预留 $'+p.estimate+'。上游费用以服务方为准，请使用无业务副作用的测试系统。</p>'+
 '<label class="inline"><input required type="checkbox" name="authorized">我已确认材料、发送范围和本批预算</label>':
 '<p class="hint">只在本机处理音频，不向外部模型发送数据。</p>')+
 (p.external&&!app.admin?button('unlock','验证管理权限','gear'):'<div class="buttons end"><button class="primary">提交到后端</button></div>')+'</form>')
 $('#confirm').onsubmit=e=>{
  e.preventDefault();const form=new FormData(e.currentTarget)
  busy(e.submitter,async()=>{
   if(current!==coverage||rev!==app.revision||JSON.stringify(draft)!==before)throw Error('当前范围已变化，不能使用上次的预检与授权。')
   const r=await submitTask('jobs',{input,signature:p.signature,requestId:request,authorized:form.has('authorized'),budget:Number(form.get('budget')||0),
    ...(form.has('protectHoldout')?{holdoutStamp:p.cohort.stamp}:{})})
   modal.close();reset();go('report/'+r.jobId)
  })
 }
}
