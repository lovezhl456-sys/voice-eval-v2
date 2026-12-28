import {loadDraft,confirmReplacement,replacementNote} from '../../planning/handoff.js'
import {actions,go,esc,toast,dialog,$,modal} from '../../ui.js'
import {setDialog} from '../../library.js'
import {saveRecipe} from '../../tasks/recipes.js'
import {regression,side} from './format.js'

const unique=list=>[...new Set(list.map(r=>r.sample))]

// 仅建立复测草稿。授权和费用检查仍由新建评测负责。
export function bindRetest(report,visible,hasFilter){
 actions.regSet=()=>setDialog(unique(report.rows.filter(regression)),report.id,report.title.slice(0,80)+' · 退步项')
 function rerun(items,basis,keep){
  if(!items.length)throw Error('没有可复测的筛选结果')
  const p=report.plan
  const samples=unique(items)
  const partial=items.length<samples.length*p.repeats
  const slot=report.paired?report.candidate:'A'
  const target=items[0]&&side(items[0])?.target
  const follow=basis||partial
  if(partial&&(!['COMPLETED','PARTIAL'].includes(report.status)||items.some(x=>!side(x)?.id||!['DONE','FAILED'].includes(side(x).status))))
   throw new Error('指定遍次包含未执行记录，请先核对原任务。')
  // 普通重测保留原计划。局部复测仅保留眼前的 A 与候选，指定遍次仍由原投递约束。
  const paired=hasFilter()&&p.targets.length>2
  const versions=paired?[p.targets[0],p.targets[slot.charCodeAt(0)-65]]:p.targets
  const targets=keep?(partial?[target]:versions):[]
  if(targets.some(x=>!x))throw Error('指定版本已不可用，请重新核对。')
  const scope=partial?'仅沿用 '+slot+' 版的指定遍次。':basis?'以 '+slot+' 版为基线。':paired?'仅复测 A 与 '+slot+' 版。':''
  const message=(hasFilter()?'当前筛选 ':'原报告 ')+items.length+' 题次 → '+samples.length+' 题。'+scope
  const accepted=hasFilter()?confirm(message+replacementNote()+'不沿用发送授权。'):confirmReplacement(message)
  if(!accepted)return
  const hint=!follow&&!p.basis&&report.scope==='FIXED'?{
   onDemand:true,kind:'compare',reference:report.id,anchor:report.id,candidate:report.candidate,
   side:report.paired?'b':'a',versus:paired?'B':report.candidate
  }:null
  loadDraft({title:p.title.slice(0,124)+' · 复测',samples,mode:p.mode,repeats:p.repeats,
    targets,basis:follow?report.id:'',basisSlot:follow?slot:'',
    ...(partial?{selection:{job:report.id,runs:items.map(x=>side(x).id)}}:{})},hasFilter()?'报告筛选 · '+slot+' 版':'原报告 · '+slot+' 版','auto',hint)
  go('new')
 }
 actions.saveFromReport=()=>{
  const {title,mode,samples,targets,repeats}=report.plan
  saveRecipe({title,mode,samples,targets,repeats})
 }
 actions.repeat=()=>rerun(visible(),false,true)
 actions.compare=()=>rerun(visible(),true,false)
 actions.retryReg=()=>{
  const items=report.rows.filter(regression)
  const p=report.plan
  if(!confirmReplacement('复测 '+items.length+' 个退步题次，以原 '+report.candidate+' 版为基线？'))return
  loadDraft({title:p.title.slice(0,124)+' · 退步复测',samples:unique(items),mode:p.mode,repeats:p.repeats,
    selection:{job:report.id,runs:items.map(x=>x.b.id)},basis:report.id,basisSlot:report.candidate},'报告退步项')
  go('new')
 }
 actions.retryMissing=()=>{
  const {plan:p,missing}=report
  dialog('选择需要补跑的通话','<form id="chooseRuns"><p>已完成的结果直接引用。未勾选的失败和取消项仍保留原状态。'+esc(replacementNote())+'</p><div class="scrollRows">'+missing.map(t=>
   '<label class="inline"><input type="checkbox" name="runs" checked value="'+esc(t.id)+'">'+esc(t.title)+' · '+esc(t.slot)+' · 第 '+t.roundNo+' 遍 · '+(t.status==='FAILED'?'失败':'取消')+'</label>').join('')+'</div><button class="primary">核对补跑计划</button></form>')
  $('#chooseRuns').onsubmit=e=>{
    e.preventDefault()
    const runs=new FormData(e.currentTarget).getAll('runs')
    if(!runs.length){toast('请至少选择一通');return}
    const slots=[...new Set(missing.filter(t=>runs.includes(t.id)).map(t=>t.slot))]
    const current=slots.length===1?slots[0]:''
    const candidate=current&&current!=='A'?current:'B'
    loadDraft({title:p.title.slice(0,124)+' · 补跑',samples:p.samples,targets:p.targets,repeats:p.repeats,mode:p.mode,
     basis:p.basis,basisSlot:p.basisSlot,selection:{job:report.id,runs}},'原报告 · 仅补失败或取消项','auto',
     {kind:'compare',anchor:report.id,reference:report.id,candidate,versus:candidate,side:current&&current!=='A'?'b':'a'})
    modal.close();go('new')
  }
 }
}
