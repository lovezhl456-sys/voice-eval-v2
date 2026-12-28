import {esc,plans,app,requestId,watchDialog} from '../../ui.js'
import {protectedPlan,sameOrder,planInput} from '../draft-store.js'
import {sampleIndex,conflicts} from '../catalog.js'
import {selectionFor} from '../selection-change.js'
import {showDifferences} from '../changes.js'
import {applyDraft,releaseNote} from '../handoff.js'
import {steps} from './data.js'
import {evaluate,windowAt} from './evaluate.js'
import {ratio,range,money,goalSlot} from './summary.js'
import {table} from './ledger.js'

function label(key,g){
 const side=goalSlot(g)
 return {current:'当前安排',focus:'原 '+side+' 错题与同类对照',only:'仅查原 '+side+' 抢答',all:'按原题单顺序'}[key]
}
function variants(data){
 const {plan,sets}=data
 const result=[['current',plan.samples]]
 for(const k of ['focus','only','all']){
  const ids=sets[k]
  if(ids.length&&!result.some(([,list])=>sameOrder(list,ids)))result.push([k,ids])
 }
 return result
}

// 另建普通专项会清掉原投递限制。既有基线不作为新发，先按候选版本说明试算假设。
function trialInput(plan,ids){
 if(protectedPlan(plan))return planInput({samples:ids,targets:plan.targets,mode:'DIRECT'})
 return planInput({...plan,samples:ids})
}
export async function comparePlans(data){
 const {plan,goal,reference}=data
 const records=[]
 for(const [key,ids] of variants(data)){
  const item={key,ids}
  if(key==='current')item.view=data.view
  else{
   const alt=trialInput(plan,ids)
   const problems=conflicts(alt)
   if(problems.length)item.problem=problems[0]
   else if(alt.targets.length){
    const facts=await steps(alt)
    item.view=evaluate(facts,reference,{...goal,...(protectedPlan(plan)?{reverse:false,versus:'B'}:{})})
   }
  }
  records.push(item)
 }
 return records
}
function costRow(data,item,n){
 const {plan,goal,reference,sets}=data
 const {key,ids,view}=item
 const index=new Map(reference.rows.map((r,i)=>[r.sample,i+1]).reverse())
 const number=id=>index.get(id)||'新增'
 const list=ids.map(number)
 const includes=new Set(ids)
 const omitted=plan.samples.filter(s=>!includes.has(s))
 const lost=sets.focus.filter(s=>!includes.has(s))
 const control=view?.controls||sets.controls.filter(x=>includes.has(x.sample))
 const extra=sets.normal.filter(x=>includes.has(x.sample)&&!control.some(c=>c.sample===x.sample))
 const count=view&&windowAt(view,n)
 const coverage=view?view.lanes.filter(l=>l.issues).map(l=>{
  const now=count[view.lanes.indexOf(l)]
  const absent=l.issues.filter(x=>!x.position).map(x=>x.number)
  return `<div>原 ${l.original}　<b>${ratio(l,now.covered)}</b> · 全批 ${ratio(l)}</div>${absent.length?'<small>未新采 '+absent.join('、')+' 号</small>':''}`
 }).join(''):'待选版本'
 const source=key==='current'?variantsOfCurrent(data):label(key,goal)
 const details=`<details><summary>查看题号与取舍</summary>
  <p>原报告顺序　${list.join('、')}</p>
  <p>同类正常对照　${control.map(x=>x.number).join('、')||'无'}${extra.length?'。其他时序正常题　'+extra.map(x=>x.number).join('、'):''}</p>
  <p>相对当前移出　${omitted.map(number).join('、')||'无'}。相对重点复测舍弃　${lost.map(number).join('、')||'无'}</p></details>`
 const risky=sets.bad.filter(x=>!includes.has(x.sample)&&!x[goal.side]?.early)
 const issue=risky.length?'含移出的其他异常 '+risky.map(x=>x.number).join('、')+' 号。':''
 const change=view&&data.view?data.view.facts.total-view.facts.total:0
 const same=key==='current'&&!protectedPlan(plan)
 return `<tr data-plan="${key}"><td><b>${esc(source)} · ${ids.length} 题</b>
   <small>抢答同类对照 ${control.length} 道</small>${details}</td>
   <td>${coverage}${view?'<small>受检侧 '+range(view.checked)+'</small>':''}</td>
   <td>${view?'<b>'+view.facts.total+' 通 · '+money(view.facts.estimate)+'</b>':'待核对'}
    ${change?'<small>'+(change>0?'少发 ':'多发 ')+Math.abs(change)+' 通</small>':''}</td>
   <td>${esc(item.problem||issue+(view?.whole?'原序同题，另查对照与证据':'专项观察，不能代替整批比较'))}
   ${lost.length?'<small>重点复测少 '+lost.map(number).join('、')+' 号</small>':''}</td>
   <td>${same?'已选':`<button class="secondary" type="button" data-trial="${key}" ${item.problem?'disabled':''}>${protectedPlan(plan)?'核对另建':'试选'} ${ids.length} 题</button>`}</td></tr>`
}
function variantsOfCurrent({plan,sets,goal}){
 const k=['focus','only','all'].find(k=>sameOrder(plan.samples,sets[k]))
 return '当前'+(k?' · '+label(k,goal):'安排')
}
export function choices(data,items,n){
 return `<h3>比较专项方案</h3><p class="small">按原报告编号。当前查看前 ${n} 通，若超过某个方案的总通数，按该方案全批计算。预留按整份新计划计，不代表实付或续跑费用。</p>
 ${protectedPlan(data.plan)?'<p class="hint">其他方案仅按当前所选系统直接回放一遍试算。另建后清除版本选择与原投递限制，须重选系统。</p>':''}
 ${table(['安排与顺序','前 N 通及全批','新发与预留','失去的检查','操作'],items.map(x=>costRow(data,x,n)))}
 <p class="small">只改变观察窗口不会改变安排。可保留当前计划，或试选后核对差异。调整题单不会改写历史记录。</p>`
}

export function stageTrial(data,item,valid,revalidate,replan){
 const {goal,plan}=data
 const edit=plans.begin(requestId())
 const staged=plans.stage(edit,item.ids,null,false)
 const locked=protectedPlan(plan)
 const next=selectionFor(staged.base,staged.info,staged.ids,null,sampleIndex())
 const title=label(item.key,goal)
 if(next.info.name==='auto')next.plan.title=title+' · '+item.ids.length+' 题'
 next.info={...next.info,origin:'专项试选 · '+title,group:'',purpose:goal}
 const notice=(locked?releaseNote(plan)+'改为直接回放一遍，重新选择版本。':'')+
   '仅替换本标签页的题单。'+(item.view?.whole?'仍需核对对照版本和原始证据。':'限逐题专项观察，不能用于整批比较。')+'应用后需重新预检。'
 let dialogCurrent
 showDifferences(plan,next.plan,null,{title:'核对试选 · '+title,notice,from:'已确认计划',to:'试选方案',
  action:(locked?'另建普通评测':'应用试选')+' · '+item.ids.length+' 题',accept:async()=>{
   const alive=()=>valid()&&dialogCurrent()&&plans.current(staged)
   if(!alive())throw Error('草稿已变化，请重新试选。')
   await revalidate()
   if(item.key!=='current'&&item.view){
    const fresh=await steps(trialInput(plan,item.ids))
    if(fresh.revision!==item.view.facts.revision)throw Error('方案或预留已变化，请重新比较。')
   }
   if(!alive())return
   applyDraft(next.plan,next.info)
   app.previousTargets=null
   replan()
  }})
 dialogCurrent=watchDialog()
}
