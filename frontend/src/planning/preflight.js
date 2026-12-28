import {app,$,modal,esc,button,dialog,watchDialog,draft,plans,api,submitTask,busy,routes,connectors,requestId,go,toast} from '../ui.js'
import {changeSummary} from '../shared/versions.js'
import {ruleNote} from '../shared/label-rules.js'
import {holdoutNote} from '../shared/holdout.js'
import {localOnly,localHint} from '../shared/local-asr.js'
import {planFigures} from './coverage.js'
import {totals} from './scope.js'
import {conflicts,sampleIndex,targetIndex} from './catalog.js'
import {planInput} from './draft-store.js'
import {watchDraft} from './handoff.js'
import {matchesPreview} from './validation.js'

function versionRole(plan,i){
 if(plan.mode==='INBOUND')return '接听 · '
 if(plan.basis)return '候选 B · '
 return i?'候选 '+String.fromCharCode(65+i)+' · ':'基线 A · '
}
export async function preflight(coverage,purpose){
 const input=planInput(draft)
 input.title=draft.title.trim()||routes[draft.mode]+' · '+(draft.mode==='INBOUND'?'接听':draft.samples.length+' 题')
 if(!input.targets.length)throw Error('请先选择一个系统')
 const problems=conflicts(input)
 if(problems.length)throw Error(problems[0])
 const valid=watchDraft(),host=$('#preview'),sameDialog=watchDialog()
 const current=()=>valid()&&host.isConnected
 const [p]=await Promise.all([api('preflight',input),coverage.ready]).catch(error=>{
  if(current()&&sameDialog())throw error
  return []
 })
 if(!current()||!sameDialog())return
 if(!matchesPreview(input,p))throw Error('预检返回的题单、投递或费用与当前计划不符，请重新核对。')
 const scope=await purpose?.verify(input,p)
 if(!current()||!sameDialog())return
 const request=requestId()
 const labels=input.targets.map(key=>targetIndex().get(key))
 const quote=totals({...p,estimate:null},labels,coverage.details())
 if(quote.reserve===null||Math.round(quote.reserve*1e6)!==Math.round(p.estimate*1e6))
  throw Error('预留费用与当前版本报价不一致，请刷新页面后重新预检。')
 const samples=sampleIndex()
 const ordered=input.mode==='INBOUND'?'':'<details id="confirmedOrder"><summary>核对本次题单与顺序 · '+p.samples.length+' 题</summary><ol class="scrollRows">'+p.samples.map(id=>'<li>'+esc(samples.get(id)?.title)+'</li>').join('')+'</ol></details>'
 const references=p.steps.filter(s=>s.reuse).length+(p.basis?p.steps.length:0)
 dialog('确认评测计划','<form id="confirm"><div class="hint"><b>'+esc(p.title)+'</b><p>'+routes[p.mode]+' · '+p.total+' 通 · 引用原记录 '+references+' 通</p></div>'+
 (scope||'')+planFigures(p,labels,coverage.details())+ordered+changeSummary()+ruleNote(p.rules,p.samples)+holdoutNote(p.cohort,true)+
 (labels.some(localOnly)?'<p class="small">'+localHint+'</p>':'')+
 (p.basis?'<p>跨批对照。基线 A 引用原任务的 '+esc(p.basisSlot)+' 版 '+p.steps.length+' 通，保留其历史记录。</p>':'')+
 (p.selection?'<details open><summary>本次执行明细</summary><div class="scrollRows">'+p.steps.filter(s=>!s.reuse).map(s=>'<p>'+esc(samples.get(s.sample)?.title)+' · '+s.slot+' · 第 '+s.round+' 遍</p>').join('')+'</div></details>':'')+
 labels.map((t,i)=>'<p><strong>'+versionRole(p,i)+esc(t.name+' · '+t.revision)+'</strong>　'+connectors[t.kind]+'</p>').join('')+
 (!p.external?(p.disclosure||[]).map(d=>'<p>'+esc(d)+'</p>').join(''):'')+
 (p.external?'<h3>数据与费用授权</h3>'+p.disclosure.map(d=>'<p>'+esc(d)+'</p>').join('')+
 '<label>本批预算上限（美元）<input required type="number" min="'+p.estimate+'" max="10000" step="0.000001" name="budget" value="'+p.estimate+'"></label>'+
 '<p class="small">按单通上限预留 $'+p.estimate+'。上游费用以服务方为准，请使用无业务副作用的测试系统。</p>'+
 '<label class="inline"><input required type="checkbox" name="authorized">我已确认材料、发送范围和本批预算</label>':
 '<p class="hint">只在本机处理音频，不向外部模型发送数据。</p>')+
 (p.external&&!app.admin?button('unlock','验证管理权限','gear'):'<div class="buttons end"><button class="primary">提交到后端</button></div>')+'</form>')
 const confirmationForm=$('#confirm')
 let edits=0
 confirmationForm.oninput=()=>{edits++}
 confirmationForm.onsubmit=e=>{
  e.preventDefault()
  const version=edits,before=JSON.stringify([...new FormData(confirmationForm)])
  busy(e.submitter,async()=>{
   if(!current()||!modal.open||!e.submitter?.isConnected||conflicts(input).length)throw Error('当前范围已变化，不能使用上次的预检与授权。')
   const confirmation=watchDialog()
   try{await purpose?.verify(input,p)}
   catch(error){
    if(confirmation()&&modal.open){
     modal.close()
     toast(error.message+' 请重新预检。')
    }
    return
   }
   if(!current()||!confirmation()||!modal.open||!e.submitter.isConnected||conflicts(input).length)return
   // 重读证据期间仍允许更改确认项。撤回、降低预算或切换首测保护都需要再次明确提交。
   const form=new FormData(confirmationForm)
   if(version!==edits||before!==JSON.stringify([...form])||!confirmationForm.checkValidity())
    throw Error('确认项已变化，本次未提交。请核对授权、预算与首测保护后再确认。')
   const submitted=plans.revision
   const goal=plans.info.purpose
   const r=await submitTask('jobs',{input,signature:p.signature,requestId:request,authorized:form.has('authorized'),budget:Number(form.get('budget')||0),
    ...(form.has('protectHoldout')?{holdoutStamp:p.cohort.stamp}:{})})
   if(goal?.kind==='formal'&&goal.gate)app.planGate={job:r.jobId,gate:goal.gate}
   if(plans.revision!==submitted){
    plans.forget();toast('原评测已提交，当前草稿保留。可到评测任务中查看。');return
   }
   plans.clear();app.previousTargets=null
   if(host.isConnected){modal.close();go('report/'+r.jobId)}
   else toast('已提交，可到评测任务中查看。')
  })
 }
}
