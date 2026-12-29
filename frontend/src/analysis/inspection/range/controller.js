import {summary} from '../pairs/entry.js'
import {btn} from '../format.js'
import {resolve,clear} from './selection.js'
import {remember} from './route.js'
import {table,ledger} from './records.js'

export function resetRange(ctx,all=false){
 ctx.expected=null
 ctx.range=null
 if(all){
  ctx.invalid=''
  ctx.privateMissing=false
  ctx.filters=clear()
  if(ctx.metric!=='all'&&!Object.hasOwn(ctx.m,ctx.metric))ctx.metric='all'
 }
}
function diffNote(delta,unit){
 const detail=(kind,ns)=>ns.length?' '+kind+' '+ns.length+'（第 '+ns.slice(0,10).join('、')+(ns.length>10?'…':'')+' 题）':''
 return '<section class="ix-scope-alert" role="alert"><b>筛选范围或依据已变化</b><p>原 '+delta.old+' '+unit+
  '，现 '+delta.now+' '+unit+'。'+detail('新增',delta.added)+detail('移出',delta.removed)+detail('投递或依据更新',delta.changed)+
  (delta.order?' 题号或顺序改变。':'')+(delta.version?' 计划、基线或受检版本改变。':'')+'</p>'+
  '<p>已暂停导出和复测。核对下方清单后再继续。</p>'+btn('acceptRange','采用当前清单','secondary','check')+'</section>'
}
function calculate(ctx){
 const r=resolve(ctx)
 if(!r.error){
  ctx.filters.page=r.page
  if(!r.delta)ctx.expected=r.snapshot
 }
 ctx.range=r
 return r
}
export function records(ctx){
 const r=calculate(ctx)
 return ledger(ctx.view,r,ctx.filters)
}
export function controls(ctx){
 const host=ctx.root.querySelector('#ixLedger')
 if(!host)return
 const r=ctx.range
 if(!r||r.error)return
 const entry=host.querySelector('#ixPairs')
 if(entry)entry.innerHTML=summary(ctx.view,r,ctx.filters)
 const blocked=!!r.delta||!r.items.length
 host.querySelector('#ixCount').textContent='当前 '+r.items.length+' '+r.metric.unit+' · 去重后 '+r.samples.length+' 题'+
  (r.last>1?' · 第 '+r.page+' / '+r.last+' 页':'')
 for(const name of ['download','proof','draft'])host.querySelector('[data-ix="'+name+'"]').disabled=blocked
 host.querySelector('[data-ix^="page:"]').disabled=r.page===1
 host.querySelectorAll('[data-ix^="page:"]')[1].disabled=r.page===r.last
 host.querySelector('.ix-scope-alert')?.remove()
 if(r.delta)host.insertAdjacentHTML('afterbegin',diffNote(r.delta,r.metric.unit))
 const side=host.querySelector('#ixSide')
 if(side)side.value=ctx.filters.side
}
export function refilter(ctx,move=false){
 const body=ctx.root.querySelector('#ixTable')
 if(!body)return
 if(!move){
  ctx.filters.page=1
  if(!ctx.range?.delta)resetRange(ctx)
 }
 const r=calculate(ctx)
 if(r.error)throw Error(r.error)
 body.innerHTML=table(r)
 remember(ctx)
 controls(ctx)
 if(move){
  body.scrollIntoView({block:'start'})
  const first=body.querySelector('tbody tr')
  if(first){first.tabIndex=-1;first.focus({preventScroll:true})}
 }
}
export function actionable(ctx){
 const range=ctx.range
 if(!range||range.error||range.delta||!range.items.length)throw Error('没有已核对的筛选结果，请先核对范围。')
 return range
}
