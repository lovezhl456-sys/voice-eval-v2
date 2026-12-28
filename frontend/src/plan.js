import {app,$,main,actions,esc,title,link,button,empty,chip,options,toast,go,save,draft,plans,connectors} from './ui.js'
import {openRecipes,saveRecipeButton} from './tasks/recipes.js'
import {changeSummary,includeTarget,updateVersions,versionOrder} from './shared/versions.js'
import {mountSelection} from './shared/selection.js'
import {localButton,localOnly,localHint} from './shared/local-asr.js'

import {planCoverage} from './planning/coverage.js'
import {totals} from './planning/scope.js'
import {selectionFor} from './planning/selection-change.js'
import {hasPlan,protectedPlan} from './planning/draft-store.js'
import {lookup,presets,sampleIndex,targetIndex,conflicts,targetReason} from './planning/catalog.js'
import {sourceLabel,showDifferences,lastChange} from './planning/changes.js'
import {applyDraft,watchDraft,releaseNote,reportPath} from './planning/handoff.js'
import {preflight} from './planning/preflight.js'
import {attachPurpose} from './planning/purpose-entry.js'

let coverage,purpose
export function plan(){
 purpose=null
 const inbound=draft.mode==='INBOUND'
 const retry=draft.selection && draft.selection.job!==draft.basis
 const locked=!!draft.basis||!!retry
 const samples=lookup(draft.samples)
 const recognition=samples.length>0&&samples.every(s=>s.labelScope==='ASR')
 const sampleCount=inbound?1:samples.length
 const list=app.targets.filter(t=>draft.targets.includes(t.id)||(!retry&&t.enabled))
 const lost=draft.targets.filter(id=>!targetIndex().has(id))
 const missing=draft.samples.length-samples.length
 if(lost.length||missing){
  coverage=null
  main.innerHTML=empty('原计划的范围已变化',[
   missing?'原选题 '+draft.samples.length+' 题，目前可用 '+samples.length+' 题':'',
   lost.length?'缺少版本列 '+lost.map(id=>String.fromCharCode((draft.basis?66:65)+draft.targets.indexOf(id))).join('、'):''
  ].filter(Boolean).join('。')+'。已保留原计划并暂停预检，请核对权限、题库及版本。',button('retry','重新核对','repeat')+
   (!locked&&!inbound&&!missing&&lost.length?button('dropMissingTargets','只移除缺失版本'):'')+
   (!locked&&!inbound?link('library','重新选题','library'):'')+(plans.previous?button('undoSelection','恢复原计划'):'')+button('clearDraft','新建空白计划','add'))
  return
 }
 const groups=presets()
 const labeled=samples.filter(s=>s.fromLabel)
 const tags=samples.slice(0,4).map(s=>chip((s.originalNo?'#'+s.originalNo+' ':'')+s.title)).join('')
 const path=inbound?{INBOUND:'接听一次电话'}:{DIRECT:'直接回放',PHONE:'SIP / RTP · PCMU',PCMA:'SIP / RTP · PCMA'}
 const sampleHtml=inbound?'<p>接听分机 '+app.phone.extension+' 的下一通电话。任务开始后 60 秒内拨入，最长通话 180 秒。</p>':
   !samples.length?'<p>选择一段或多段录音，再勾选要测试的版本。</p><div class="buttons">'+link('library/import','导入录音','upload','primary')+link('library/batch','批量导入','library')+link('library','从用例库选择','library')+'</div>':
   '<div class="tags">'+tags+(samples.length>4?chip('另 '+(samples.length-4)+' 题'):'')+'</div><p>已选 '+samples.length+' 题 · 原声共 '+(samples.reduce((a,s)=>a+s.spec.durationMs,0)/1000).toFixed(1)+' 秒</p>'
 main.innerHTML=title(inbound?'新建接听任务':retry?'按原版本与轮次补跑':locked?'用相同录音复测':'新建评测',
   retry?'仅执行已勾选项，其他通话沿用原结果。':locked?'直接引用上一批的结果，只执行新版本。':'单个版本会保存为基线。最多选择 5 个版本，以首个为对照逐题比较。',
   (locked||inbound)?button('clearDraft','另建评测','add'):button('clearDraft','新建空白计划','add')+openRecipes()+link('phone','电话接入','phone'))+
 (!inbound?'<section class="panel pad purpose-panel" id="purposePanel" aria-label="评测目的与可判范围" tabindex="-1" hidden><div data-controls></div><div data-catalog></div><div data-answers></div></section>':'')+
 '<div class="plan"><div><section class="panel pad"><div class="spread"><h2 tabindex="-1" id="selectionTitle">1　'+(inbound?'接听设置':'选择录音')+'</h2>'+
 (samples.length&&!locked&&!inbound?link('library','更换录音',null,'text'):'')+'</div>'+sampleHtml+
 (!inbound&&samples.length?'<p class="small" id="planSource">'+esc(sourceLabel(draft,plans.info))+'</p><div id="planSelection"></div><div id="planMatrix"></div>':'')+
 (!inbound&&labeled.length?'<p class="hint">含 '+labeled.length+' 道标注用例。只投递客户声道，按已确认的时序或识别参考判分。请选可边听边答的系统，整段 WAV 不适用。</p>':'')+
 (!inbound&&!locked&&groups.length?'<div class="preset"><b>快捷选题</b>'+groups.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':'')+
 '<label>评测方式<select id="mode" '+(locked||inbound?'disabled':'')+'>'+options(path,draft.mode)+'</select></label>'+
 (['PHONE','PCMA'].includes(draft.mode)?'<p class="hint">内置系统经本机 SIP 和双向 RTP 回环。选择 SIP 测试分机才会呼叫已登记的对端。</p>':'')+
 '</section><section class="panel pad"><div class="spread"><h2>2　选择被测系统</h2><div class="buttons">'+(retry?'':(recognition?localButton():'')+button('addTarget','接入系统','add','text'))+'</div></div>'+
 (recognition&&app.localRecognition?'<p class="small">'+localHint+'</p>':'')+
 (locked?'<p class="hint">'+(retry?'只补跑原任务的指定通话。':'本次基线 A 使用原任务的 '+esc(draft.basisSlot)+' 版。')+link(reportPath(draft),retry?'查看原任务':'查看基线','arrow','text')+'</p>':'')+
 (list.length?'<div class="stack" id="systemChoice">'+list.map(t=>{
   const reason=targetReason(t,samples,draft.mode)
   return '<label class="pick '+(reason?'disabled':'')+'"><input type="checkbox" value="'+t.id+'" '+(retry?'checked disabled':draft.targets.includes(t.id)?'checked':reason?'disabled':'')+'><span><b>'+esc(t.name)+' · '+esc(t.revision)+'</b><p>'+connectors[t.kind]+' · '+(localOnly(t)?'直接回放 · 仅识别题':t.kind==='WAV'?'单轮批量回放':'单轮、多轮、插话与批量回放')+'</p>'+(reason?'<small>'+reason+'</small>':'')+'</span><span data-role="'+t.id+'"></span></label>'
  }).join('')+'</div>':'<p>还没有已启用的语音系统。可用本机回声先验证录音和时序。</p>'+button('addTarget:ECHO','添加本机回声','target'))+
 '<div id="planVersions"></div></section></div><section class="panel pad summary cvSummary"><h2>3　提交计划</h2><label>评测名称<input id="jobName" maxlength="150" placeholder="例如 售后打断策略复测" value="'+esc(draft.title)+'"></label>'+
 (!inbound?'<label>'+(draft.selection?'原计划遍数（本次只执行选中项）':'每题重复次数')+'<input id="repeats" type="number" min="1" max="10" value="'+esc(draft.repeats)+'" '+(locked?'disabled':'')+'></label>':'')+
 (!inbound?'<div id="purpose"><button type="button" class="text" data-toggle aria-expanded="false" aria-controls="purposePanel">这次想验证什么</button><div data-mini></div></div>':'')+
 '<div id="count"></div>'+(locked||inbound?'':saveRecipeButton())+'<button id="preview" class="primary block" data-act="preview">预检并确认</button><p class="small">提交后由后端独立执行，离开页面不会停止任务。</p></section></div>'
 if($('#planSelection'))mountSelection($('#planSelection'),samples)
 let expanded=null
 purpose=attachPurpose($('#purpose'),$('#purposePanel'),()=>{
  plan()
  queueMicrotask(focusSelection)
  toast('已应用试选，可撤销。请重新预检。')
 },facts=>{
  if(expanded===facts)return
  expanded=facts
  const figures=$('#countFigures')
  if(figures)figures.innerHTML=coverage.draw(draft.targets.map(id=>targetIndex().get(id)),expanded)
 })
 coverage=planCoverage(draft,samples,()=>{
  const {first,act}=$('#count :focus')?.dataset||{}
  update()
  if(first!=null)$('#count [data-first="'+first+'"]')?.focus({preventScroll:true})
  else if(act)$('#count [data-act="'+act+'"]')?.focus({preventScroll:true})
 })
 $('#mode').onchange=e=>{draft.mode=e.target.value;save();plan();$('#mode').focus({preventScroll:true})}
 $('#jobName').oninput=e=>{
  draft.title=e.target.value;save(true)
  if($('#planSource'))$('#planSource').textContent=sourceLabel(draft,plans.info)
 }
 if($('#repeats'))$('#repeats').oninput=e=>{draft.repeats=Number(e.target.value);save();update()}
 function update(){
  purpose?.sync()
  const n=draft.targets.length
  document.querySelectorAll('[data-role]').forEach(el=>{
   const position=draft.targets.indexOf(el.dataset.role)
   el.innerHTML=position<0?'':chip(draft.basis?'候选 B':position===0?(inbound?'接听':'基线 A'):'候选 '+String.fromCharCode(65+position),'green')
  })
  const targets=draft.targets.map(id=>targetIndex().get(id))
  const {fresh}=totals(draft,targets,coverage.details())
  const runnable=fresh===null?n>0&&sampleCount>0:fresh>0
  const valid=Number.isInteger(draft.repeats)&&draft.repeats>=1&&draft.repeats<=10
  const math=draft.selection?'按指定版本、用例和轮次执行':inbound?'自然来电只记录实际对话':
   draft.basis?'仅执行候选版本，沿用原始题次':sampleCount+' 题 × '+n+' 版本 × '+draft.repeats+' 遍'
  const figures=coverage.draw(targets,expanded)
  const invalid=conflicts(draft,samples)
  $('#count').innerHTML=lastChange()+(valid?'<p>'+math+'</p><div id="countFigures">'+figures+'</div>':'')+versionOrder()+changeSummary()+
   (invalid.length?'<p class="warn" id="setConflict">'+invalid.map(esc).join('<br>')+'。保留原选择，请调整后重新预检。</p>':!n?'<p class="small">请选择被测系统后预检。</p>':'')
  const preview=$('#preview')
  preview.dataset.planBlocked=String(invalid.length>0||!runnable)
  preview.disabled=preview.dataset.planBlocked==='true'||preview.dataset.pending==='true'
  const savePlan=$('[data-act=saveRecipe]')
  if(savePlan)savePlan.disabled=preview.dataset.planBlocked==='true'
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
  if(targetReason(targetIndex().get(c.value),samples,draft.mode))c.disabled=true
  update()
 }
 update()
 save()
}
actions.dropMissingTargets=()=>{
 if(draft.basis||draft.selection||draft.mode==='INBOUND')return
 const available=new Set(app.targets.map(t=>t.id))
 updateVersions(draft.targets.filter(id=>available.has(id)))
 plan()
}
actions.clearDraft=()=>{
 if(hasPlan(draft)&&!confirm('新建空白计划将清空选题、名称、版本、线路、遍数、基线引用及暂选。继续吗？'))return
 plans.clear();app.previousTargets=null
 plan();focusSelection()
}
function focusSelection(){
 const anchor=$('#selectionTitle')||$('[data-act=retry]')
 anchor?.focus({preventScroll:true})
 anchor?.scrollIntoView({block:'nearest'})
}
export function switchPreset(group){
 const next=selectionFor(draft,plans.info,group.samples,group,sampleIndex())
 const current=watchDraft()
 const commit=()=>{
  if(!current())throw Error('计划已变化，请重新选择题组。')
  applyDraft(next.plan,next.info)
  if(location.hash==='#new'){
   plan()
   const picked=$('[data-act="use:'+group.id+'"]')
   picked?.focus({preventScroll:true})
   picked?.scrollIntoView({block:'nearest'})
  }else{app.focusPlan=true;go('new')}
 }
 if(!protectedPlan(draft)){commit();return}
 showDifferences(draft,next.plan,null,{title:'核对并另建普通评测',notice:releaseNote(draft)+'改为直接回放一遍，请重新选系统并预检。',action:'另建普通评测',accept:commit})
}
function locate(id){app.locateSample=id;go('library')}
actions.checkChange=()=>{
 if(plans.previous)showDifferences(plans.previous.plan,draft,locate)
}
actions.undoSelection=()=>{
 const previous=plans.previous,current=watchDraft()
 if(!previous)return
 const restore=()=>{
  if(!current())throw Error('计划已变化，请重新核对。')
  plans.undo(previous.dirty);app.previousTargets=null
  plan();queueMicrotask(focusSelection);toast('已恢复原计划，请重新预检。')
 }
 if(!previous.dirty){restore();return}
 showDifferences(draft,previous.plan,null,{title:'换题后又修改了计划',from:'当前计划',to:'待恢复的计划',notice:'恢复旧计划会替换当前名称、版本、线路与遍数。请核对后选择，恢复后需重新预检。',action:'恢复核对后的旧计划',accept:restore})
}
actions.preview=async(_,control)=>{
 control.dataset.pending='true'
 try{await preflight(coverage,purpose)}finally{delete control.dataset.pending}
}
