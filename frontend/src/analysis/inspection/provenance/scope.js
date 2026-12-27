import {slot,pairName} from '../range/selection.js'
import {esc} from '../../../ui.js'
import {ids,trackName} from '../format.js'

export function scopeFor(ctx){
 return {job:ctx.view.job.id,candidate:ctx.view.candidate,slot:slot(ctx),baseline:ctx.prior?.job.id||ctx.base||'',...(!ctx.view.job.paired?{paired:false}:{})}
}
export const sameScope=(a,b)=>['job','candidate','slot','baseline'].every(k=>a?.[k]===b?.[k])
export const scopeText=s=>'批次 '+(ids(s.job)||'未知')+' · '+(s.paired===false||Number(s.targetCount)===1&&!s.linked?'仅 A 版':s.candidate?'A 对 '+s.candidate:'候选未知')+
 ' · 检查 '+(s.slot||'未知')+' · 基线 '+(s.baseline===''?'无':ids(s.baseline)||'未知')

export function version(view,key){
 const cells=view.sides[key==='A'?0:1]||[]
 const values=[...new Set(cells.map(c=>c.run?.target).filter(Boolean))]
 return values.map(id=>({id,label:view.job.names?.[id]||'名称未知'}))
}
export function facts(view){
 const job=view.job,p=job.plan
 return {job:job.id,status:job.status,mode:p.mode||job.mode,candidate:view.candidate,paired:job.paired,
  rules:p.rules,plan:p.signature,path:p.routeHash,versions:Object.fromEntries(view.sides.map(arr=>[arr[0].side,version(view,arr[0].side)]))}
}
export function manifest(ctx){
 const v=ctx.view,s=scopeFor(ctx),b=ctx.prior
 const label=view=>view.sides.map(a=>esc(a[0].side)+' · '+esc(trackName(view,a[0].k==='a'?'first':'second')||'版本未知')+
   '　'+esc(version(view,a[0].side).map(t=>t.id).join(' / ')||'无投递')).join('<br>')
 const row=view=>'<p>'+esc(view.job.title)+' · '+esc(view.job.id)+'<br>'+label(view)+
  '<br>判据 '+esc(view.job.plan.rules||'未知')+' · 线路 '+esc(view.job.plan.routeHash||'未知')+'</p>'
 const count=v.rows.length
 return '<details class="ix-proof-scope"><summary><b>'+esc(pairName(v))+'</b> · 检查 '+esc(s.slot)+' 版　'+
  esc('批次 '+ids(s.job)+' · '+(ctx.referenceNote?'基线待核':b?'较早基线 '+ids(s.baseline):'无较早基线')+' · 判据 '+(v.job.plan.rules||'未知'))+
  '　<span>查看版本和范围</span></summary><strong>本次</strong>'+row(v)+(b?'<strong>较早基线</strong>'+row(b):'')+
  '<p>本次选列共 '+count+' 题次、'+v.calls.length+' 通。概览按所列版本统计。检查侧决定跨批验证及冻结的对象，不会把成对统计改成单路。</p></details>'
}
