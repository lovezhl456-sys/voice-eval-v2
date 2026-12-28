import {totals} from './scope.js'
import {protectedPlan,sameOrder,planInput} from './draft-store.js'

export function checkIds(ids,index){
 if(!ids.length||ids.length>400)throw Error('请选 1 至 400 题。')
 if(new Set(ids).size!==ids.length||ids.some(id=>!index.has(id)))throw Error('题单含重复或失效用例，请核对后重选。')
}

// 不凭字面判断名称来源。手填同名、旧版名称和明确命名的方案均保留原文。
export function replaceSet(draft,group,catalog,info){
 if(!group||group.paused)throw Error('这组题已不可用，请刷新用例库。')
 checkIds(group.samples,catalog instanceof Map?catalog:new Set(catalog.map(s=>s.id)))
 const locked=protectedPlan(draft)
 const automatic=locked||info?.name==='auto'||!draft.title?.trim()
 const next={samples:[...group.samples],title:automatic?group.name:draft.title}
 if(!locked)Object.assign(next,{mode:draft.mode,repeats:draft.repeats,targets:[...draft.targets]})
 return next
}

export function selectionFor(base,info,ids,group,index){
 const separate=protectedPlan(base)
 const next=replaceSet(base,group||{samples:ids,name:'自选 '+ids.length+' 题'},index,info)
 if(!sameOrder(next.samples,ids))throw Error('这组题已变化，请重新选择，核对后再应用。')
 const source=separate?{}:info
 const name=separate||!base.title?.trim()?'auto':info.name
 const fields={name,group:group?.id||source.group||'',origin:group?'快捷题组':source.origin||'用例库'}
 if(source.purpose)fields.purpose=source.purpose
 else if(!group&&source.referenceHint)fields.referenceHint=source.referenceHint
 return {plan:planInput(next),info:fields}
}

// 按保留题之间的相对顺序比较。仅在开头删除一题，不应把后续所有题判为调序。
export function difference(before,after){
 const from=new Map(before.map((id,i)=>[id,i])),to=new Map(after.map((id,i)=>[id,i]))
 const kept=before.filter(id=>to.has(id))
 const added=after.filter(id=>!from.has(id)),removed=before.filter(id=>!to.has(id))
 const reordered=after.filter(id=>from.has(id)).filter((id,i)=>id!==kept[i])
 return {kept:kept.length,added,removed,reordered,from,to}
}
const money=n=>n==null?'待核对':'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6})
export function summarizeChange(before,after,targets,delta,applied=true){
 if(!before||protectedPlan(before)||protectedPlan(after)||!before.samples.length)return ''
 const d=delta||difference(before.samples,after.samples)
 if(!d.added.length&&!d.removed.length&&!d.reordered.length)return ''
 const parts=['保留 '+d.kept+' 题，移出 '+d.removed.length+' 题，新增 '+d.added.length+' 题']
 if(d.reordered.length)parts.push('顺序变化 '+d.reordered.length+' 题')
 const valid=p=>p.targets.length&&Number.isInteger(p.repeats)&&p.repeats>0&&p.repeats<=10
 if(valid(before)&&valid(after)){
  const catalog=targets instanceof Map?targets:new Map(targets.map(t=>[t.id,t]))
  const counts=p=>totals(p,p.targets.map(id=>catalog.get(id)))
  const a=counts(before),b=counts(after)
  parts.push('新发 '+a.fresh+' → '+b.fresh+' 通','预留 '+money(a.reserve)+' → '+money(b.reserve))
 }
 return parts.join(' · ')+(applied?'。请重新预检。':'')
}
