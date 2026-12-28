import {api,app,plans} from '../../ui.js'
import {targetIndex,conflicts} from '../catalog.js'
import {planInput} from '../draft-store.js'
import {checkedFacts,checkedReference} from './check.js'
import {evaluate} from './evaluate.js'
import {focusSets} from './selections.js'
import {readiness} from './readiness.js'
import {defaults} from '../../shared/gates.js'

export const purposes={verify:'验证原错题',compare:'比较版本',formal:'正式验收'}
export function initial(plan){
 // 有明确来源任务的回归集可核对原批次。手工方案与普通题组不按标题、相似题数猜测。
 const source=app.sets.find(g=>g.id===plans.info.group)?.source
 const job=plan.selection?.job||plan.basis||(/^[a-f0-9-]{36}$/.test(source)?source:'')
 const linked=job&&job===plan.basis,other=linked&&plan.basisSlot!=='A'
 return {kind:job||plan.targets.length>1?'compare':'verify',anchor:job,reference:app.admin?job:'',
  candidate:other?plan.basisSlot:'B',side:other?'b':'a',reverse:!!other,versus:'B'}
}

export async function steps(plan){
 const input=planInput(plan)
 // 名称不影响判断。试算不传手填内容，正式预检仍使用真实名称。
 input.title='固定回放范围试算'
 const p=await api('plan/steps',input)
 return checkedFacts(input,p,targetIndex())
}
async function history(goal){
 if(!app.admin)throw Error('需要管理权限才能核对历史证据，请先验证管理授权。')
 const q=new URLSearchParams({job:goal.reference,candidate:goal.candidate})
 return checkedReference(goal,await api('plan/reference?'+q))
}

// 同一页面只在相同参照、同一候选列下共享读取。刷新、正式预检、确认提交必须重新读取。
export function reader(){
 let prior
 return async (plan,goal,refresh=false)=>{
  const problems=conflicts(plan)
  const id=goal.reference
  const key=JSON.stringify([id,goal.candidate])
  if(refresh||prior?.key!==key)prior={key,task:id?history(goal):null}
  const [reference,facts]=await Promise.all([prior.task,
    !problems.length&&plan.samples.length&&plan.targets.length?steps(plan):null])
  if(reference&&goal.side==='b'&&!reference.paired)throw Error('原参照只有 A 版，请重新选择受检侧。')
  const view=facts?evaluate(facts,reference,goal):null
  const formal=view&&goal.kind==='formal'?readiness(facts,goal.gate||defaults(),view.plan):null
  if(formal&&reference&&!view.compatible)formal.gaps.push('历史参照与当前线路或判据不一致，不能沿用该参照作正式比较')
  const sets=view?.sets||(reference?focusSets(reference.rows,goal.side,reference.paired):null)
  return {plan,goal,reference,view,facts,formal,sets,problems}
 }
}

export function currentKey(draft,goal){
 const input=planInput(draft)
 delete input.title
 return JSON.stringify([input,goal,app.admin,input.targets.map(id=>{
  const t=targetIndex().get(id)
  return [t?.enabled,t?.reserve,t?.revision,t?.kind]
 })])
}
