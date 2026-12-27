import {totals} from './scope.js'

// 快捷换题只复制可编辑的计划字段。复测引用、授权、预算和服务端预检凭据都留在原计划。
export function replaceSet(draft,group,catalog,sets){
 if(!group||group.paused||!group.samples.length||group.samples.length>400)throw Error('这组题已不可用，请刷新用例库。')
 const ids=new Set(catalog.map(s=>s.id)),unique=new Set(group.samples)
 if(unique.size!==group.samples.length||group.samples.some(id=>!ids.has(id)))throw Error('题组含有重复或不可用的用例，请先核对原题组。')
 const locked=draft.mode==='INBOUND'||draft.selection||draft.basis
 const generated=sets.some(s=>s.name===draft.title&&s.samples.length===draft.samples.length&&s.samples.every((id,i)=>draft.samples[i]===id))
 const next={samples:[...group.samples],title:locked||!draft.title?.trim()||generated?group.name:draft.title}
 if(!locked){
  next.mode=draft.mode
  next.repeats=draft.repeats
  next.targets=[...draft.targets]
 }
 return next
}

export function summarizeChange(before,after,targets){
 if(!before||before.selection||before.basis||before.mode==='INBOUND'||!before.samples.length)return ''
 const selected=new Set(after.samples)
 const kept=before.samples.filter(id=>selected.has(id)).length
 if(kept===before.samples.length&&kept===selected.size)return ''
 const parts=['保留 '+kept+' 题，移出 '+(before.samples.length-kept)+' 题，新增 '+(selected.size-kept)+' 题']
 const catalog=new Map(targets.map(t=>[t.id,t]))
 const money=n=>n==null?'待核对':'$'+Number(n).toFixed(2)
 const counts=p=>totals(p,p.targets.map(id=>catalog.get(id)))
 if(before.targets.length&&after.targets.length&&Number.isInteger(after.repeats)&&after.repeats>0&&after.repeats<=10){
  const a=counts(before),b=counts(after)
  parts.push('新发 '+a.fresh+' → '+b.fresh+' 通','预留 '+money(a.reserve)+' → '+money(b.reserve))
 }
 return parts.join(' · ')+'。请重新预检。'
}
