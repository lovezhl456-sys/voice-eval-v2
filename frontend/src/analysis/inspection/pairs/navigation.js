import {modal} from '../../../ui.js'
import {nextSide} from './eligibility.js'

// 只在当前历史条目保留身份、位置和进入时的名单，不保存人工输入、转写和票据。
export function checkpoint(s,open=true){
 if(location.hash!==s.path||!s.stats)return
 const state={path:s.path,open,position:s.position,listPosition:s.listPosition,ids:s.scope.map(x=>x.id),version:s.version,
  pending:s.saving||!!s.unverified,filter:s.filter,page:s.page,order:s.order,n:s.n,turn:s.turn,side:s.side,inList:s.inList,
  initial:[...s.initial],completed:[...s.completed]}
 s.savedPoint=state;history.replaceState({...history.state,pairReview:state},'')
}
export function previous(s){
 const x=history.state?.pairReview
 if(!x||x.path!==s.path||x.version!==s.version||s.scope.length!==x.ids?.length||
  !s.scope.every(({id},i)=>x.ids[i]===id))return
 return x
}
export function position(ctx,control){
 const table=ctx.root.querySelector('#ixTable .ix-table')
 return {action:control?.dataset.ix,row:control?.closest('tr')?.dataset.rowKey,
  top:table?.scrollTop,left:table?.scrollLeft,y:window.scrollY}
}
export function focusOrigin(s){
 const {ctx,position:p}=s
 if(!ctx.alive()||modal.open||location.hash!==s.path)return
 const table=ctx.root.querySelector('#ixTable .ix-table')
 const target=Array.from(ctx.root.querySelectorAll('[data-ix^="pair:"]')).find(x=>
  x.dataset.ix===p.action&&(!p.row||x.closest('tr')?.dataset.rowKey===p.row))
 if(table){table.scrollTop=p.top;table.scrollLeft=p.left}
 window.scrollTo(0,p.y)
 const choice=target||ctx.root.querySelector('#ixPairs button,#ixLedger button')
 choice?.focus({preventScroll:true})
}
export function select(s,n,restore){
 const r=s.rows.get(n)
 if(!r)throw Error('原清单中未找到指定题次。')
 const next=nextSide(r)
 s.n=n;s.inList=false
 s.turn=next.turn;s.side=next.side
 if(restore&&r.both&&r.sides.some(x=>x.c.k===restore.side&&x.c.turns.some(t=>t.turn===restore.turn))){
  s.side=restore.side;s.turn=restore.turn
 }
 s.positions.clear();s.started=performance.now()
 s.render()
}
export function progress(s){
 const rows=s.stats.buckets[s.filter]
 s.order=rows.map(r=>r.item.n)
 if(!s.order.length)return
 const first=rows.find(r=>!r.both)||rows[0]
 select(s,first.item.n)
}

// 清单内的滚动和页码与原报告分开。当前项已移出筛选时，回到清单计数。
export function rememberList(s,action){
 const table=s.box.querySelector('.pr-scroll')
 s.listPosition={action,y:modal.scrollTop,top:table?.scrollTop,left:table?.scrollLeft,
  explanation:s.box.querySelector('.pr-math')?.open}
}
export function restoreList(s){
 const p=s.listPosition
 if(!p)return
 const table=s.box.querySelector('.pr-scroll')
 const el=Array.from(s.box.querySelectorAll('[data-pair]')).find(x=>x.dataset.pair===p.action&&!x.disabled)
 if(!table||!el)return
 s.box.querySelector('.pr-math').open=!!p.explanation
 table.scrollTop=p.top;table.scrollLeft=p.left
 modal.scrollTop=p.y
 el.focus({preventScroll:true})
}
