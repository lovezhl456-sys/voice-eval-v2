import {actions,reset,go,esc,toast,dialog,$,modal} from '../../ui.js'
import {setDialog} from '../../library.js'
import {saveRecipe} from '../../tasks/recipes.js'
import {regression,side} from './format.js'

const unique=list=>[...new Set(list.map(r=>r.sample))]

// 仅建立复测草稿。授权和费用检查仍由新建评测负责。
export function bindRetest(report){
 actions.regSet=()=>setDialog(unique(report.rows.filter(regression)),report.id,report.title.slice(0,80)+' · 退步项')
 function rerun(items,basis,keep){
  const p=report.plan
  const samples=unique(items)
  const partial=items.length<samples.length*p.repeats
  const slot=report.paired?report.candidate:'A'
  const target=items[0]&&side(items[0])?.target
  const follow=basis||partial
  if(partial&&!['COMPLETED','PARTIAL'].includes(report.status))throw new Error('请先从原报告复测未完成项')
  reset({title:p.title.slice(0,124)+' · 复测',samples,mode:p.mode,repeats:p.repeats,
    targets:keep?(partial?[target]:p.targets):[],basis:follow?report.id:'',basisSlot:follow?slot:'',
    ...(partial?{selection:{job:report.id,runs:items.map(x=>side(x).id)}}:{})})
  go('new')
 }
 actions.saveFromReport=()=>{
  const {title,mode,samples,targets,repeats}=report.plan
  saveRecipe({title,mode,samples,targets,repeats})
 }
 actions.repeat=()=>rerun(report.rows,false,true)
 actions.compare=()=>rerun(report.rows,true,false)
 actions.retryReg=()=>{
  const items=report.rows.filter(regression)
  const p=report.plan
  reset({title:p.title.slice(0,124)+' · 退步复测',samples:unique(items),mode:p.mode,repeats:p.repeats,
    selection:{job:report.id,runs:items.map(x=>x.b.id)},basis:report.id,basisSlot:report.candidate})
  go('new')
 }
 actions.retryMissing=()=>{
  const {plan:p,missing}=report
  dialog('选择需要补跑的通话','<form id="chooseRuns"><p>已完成的结果直接引用。未勾选的失败和取消项仍保留原状态。</p><div class="scrollRows">'+missing.map(t=>
   '<label class="inline"><input type="checkbox" name="runs" checked value="'+esc(t.id)+'">'+esc(t.title)+' · '+esc(t.slot)+' · 第 '+t.roundNo+' 遍 · '+(t.status==='FAILED'?'失败':'取消')+'</label>').join('')+'</div><button class="primary">核对补跑计划</button></form>')
  $('#chooseRuns').onsubmit=e=>{
    e.preventDefault()
    const runs=new FormData(e.currentTarget).getAll('runs')
    if(!runs.length){toast('请至少选择一通');return}
    reset({title:p.title.slice(0,124)+' · 补跑',samples:p.samples,targets:p.targets,repeats:p.repeats,mode:p.mode,
     basis:p.basis,basisSlot:p.basisSlot,selection:{job:report.id,runs}})
    modal.close();go('new')
  }
 }
}
