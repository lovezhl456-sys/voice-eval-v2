import {button,esc,link,chip,icon} from '../../ui.js'
import {picks} from './outcomes.js'

const names={focus:'时序改善',risk:'优先复听',loss:'内容退步线索',gain:'内容改善',resolved:'改善后有回应',conflict:'改善后仍有问题',uncertain:'改善后待核',
 unheard:'内容待核',known:'双方可判',missed:'未有效回应',onTime:'候选按时',both:'候选按时且回应',former:'A 按时且回应',lateA:'A 按时',excluded:'不可共同判断'}
export function riskOrder(d){
 return d?.lost?0:d?.sign?1:d?.conflict?2:d?.risk?3:d?.fixed?4:5
}
export function matchesFilter(key,d){
 return Object.hasOwn(picks,key)?!!(d&&(d.a||d.b)&&picks[key](d)):null
}
export function deskRoute(r,x){
 const side=x.b?r.candidate:'A'
 return 'labels/answers/'+r.id+'~'+r.candidate+'~'+(x.b||x.a).id+'~~all~'+side
}
export function sourceLabel(d,key){
 const v=d?.[key]
 return v?'<small class="ivaVerdict '+v.kind+'">'+esc(v.label)+'</small>':''
}
export function changeReason(d,kind){
 if(!d?.b)return ''
 const fact=d.lost?(kind==='assisted'?'内容退步线索':'已确认内容退步'):d.gain?'内容改善':d.sign?'初筛有退步线索':
  d.pending?'内容待核':d.b.kind==='miss'?'未有效回应':'回应有效'
 return '<small class="ivaVerdict '+(d.lost||d.sign?'miss':d.pending?'pending':'')+'">'+fact+'</small>'
}

export function header(r,summary,filter,kind){
 const {stats:s}=summary[kind],src=kind==='assisted',col=r.candidate
 if(!s.n)return '<p class="hint">本批没有需要实际回答的标注题。可在时序复核中按各题判据核对。</p>'
 const pick=(key,title,css='')=>`<button type="button" data-act="filter:${key}" class="${css}" aria-pressed="${filter===key}">${title}</button>`
 const score=(k,v,base)=>pick(k,'<strong>'+(v==null?'—':v)+'</strong><small> / '+base+'</small>','ivaNum')
 const card=(name,k1,n1,k2,n2,hint)=>`<div><b>${name}</b><div class="ivaRange">${score(k1,n1,s.a.n)}<span>→</span>${score(k2,n2,s.b.n)}</div><small>${hint}</small></div>`
 const toggle=summary.assisted?`<div class="ivaMode">${['assisted','human'].map(k=>`<button data-act="gradeSource:${k}" aria-pressed="${k===kind}">${k==='human'?'人工复核':'AI 辅助观察'}</button>`).join('')}</div>`:''
 const part=(key,name,color='')=>pick(key,'<span>'+name+'</span><b>'+s[key]+'</b>',color)
 return `<section class="ivaBoard panel">
 <div class="spread ivaTop"><h2>本轮变化 <span>A → ${esc(col)}</span></h2>${toggle}
 <span class="small">${src?'只读记录 · 未计入人工意见或验收':'人工意见与确定无声 · 未审保留待核'}${summary.partial?' · 辅助材料不完整':''}</span></div>
 <div class="ivaGrid">
 ${card('按时接话','lateA',s.lateA,'onTime',s.onTime,'按原观察窗和原始时序判据')}
 ${card('按时且回应','former',!src&&!s.a.human?null:s.former,'both',!src&&!s.b.human?null:s.both,src||s.a.human||s.b.human?'已回应需求或提出必要澄清':'尚无人工确认，不作通过率判断')}
 <div><b>单看内容</b><div class="ivaRange">${pick('gain','<strong>'+(s.known?'+'+s.gain:'—')+'</strong> 改善','ivaNum')}${pick('loss','<strong>'+s.loss+'</strong> '+(src?'风险':'含初筛线索'),'ivaNum miss')}</div>
 ${pick('known','双方可判 '+s.known+' 对','ivaLink')} · ${pick('excluded','其余 '+s.excluded,'ivaLink')}</div>
 <div><b>${esc(col)} 版待核</b><div class="ivaRange">${score('unheard',s.unheard,s.b.n)}</div>${pick('missed','未有效回应 '+s.missed+' 通','ivaLink')}</div>
 </div>
 <div class="ivaBreak"><span>${icon('wave')} 时序改善 <strong>${s.focus}</strong> 题次</span>
 ${s.focus?part('resolved','有回应','ok')+part('conflict','仍有问题','miss')+part('uncertain','待核','pending'):'<small>暂无可判的时序改善</small>'}
 ${pick('risk','优先复听 · '+s.risk,'ivaPriority')}</div>
 <div class="ivaScope"><small>${src?'内容风险须听原声确认。':'当前 A 与 '+esc(col)+' 已有人工复核 '+s.a.human+' / '+s.a.n+'、'+s.b.human+' / '+s.b.n+' 通。'} 原判与复核分别保留。</small>
 ${button('exportInsights','脱敏导出','jobs','text')}</div></section>`
}
export function activeTag(key,n,src){
 if(!Object.hasOwn(names,key))return ''
 return `<div class="ivaActive">${chip(names[key]+' · '+n+' 题次','blue')}<small>${src==='assisted'?'AI 辅助观察':'人工复核'} · 仅筛选明细，汇总仍按全批</small>${button('filter:all','清除','close','text')}</div>`
}
// 仅导出本轮当前范围的聚合数字和判断类别，排除原文、编号、音轨和地址。
export function exportSummary(list,kind,filter,stats){
 const count=k=>list.filter(x=>matchesFilter(k,x.d)).length
 const csv=[['复核来源','明细范围','全批应答题次','筛选题次','双方可判','时序改善','改善后未答好','内容退步线索','候选待核','执行失败题次'],
 [kind==='assisted'?'AI 辅助观察（只读）':'人工意见与确定无声',names[filter]||({all:'全部',REGRESSED:'原判退步',FIXED:'原判修复',pending:'待复听',failed:'执行失败'})[filter]||'当前筛选',
 stats.n,list.length,count('known'),count('focus'),count('conflict'),count('loss'),count('unheard'),list.filter(x=>[x.a,x.b].some(t=>t?.status==='FAILED')).length]]
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 a.download='评测报告-脱敏摘要.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
