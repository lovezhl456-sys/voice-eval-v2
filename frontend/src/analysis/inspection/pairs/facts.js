import {api} from '../../../ui.js'
import {rowId,evaluatePair} from './eligibility.js'
import {coverage} from './coverage.js'

// 界面列与实际来源列可能不同，始终按报告里的原投递核对，不按当前列名重配。
function verify(item,bindings,sources){
 const r=item.row
 const source=sources.get(r.sample)
 if(item.cells.some(c=>c.run?.id)&&(!source||source.fingerprint!==r.fingerprint))
  throw Error('原题或指纹变化，请返回报告重新核对。')
 for(const c of item.cells){
  const run=c.run
  if(!run?.id)continue
  const b=bindings.get(run.id)
  if(!b||b.run!==run.id||b.sample!==r.sample||b.round!==r.round||b.target!==run.target||b.slot!==run.slot||
   c.origin&&b.job!==c.origin||c.state&&(c.state.run!==b.run||c.state.job!==b.job||c.state.sample!==b.sample))
   throw Error('第 '+item.n+' 题 '+c.side+' 侧投递来源变化，请返回报告刷新。')
 }
}
export async function readLinks(items,alive){
 const ids=[...new Set(items.flatMap(r=>r.cells.map(c=>c.run?.id)).filter(Boolean))]
 const bindings=new Map(),sources=new Map()
 for(let i=0;i<ids.length&&alive();i+=200){
  const selected=ids.slice(i,i+200)
  const answer=await api('inspections/pairs',selected)
  if(!alive())return
  if(answer.bindings.length!==selected.length)throw Error('未取得完整投递依据，可重新读取。')
  for(const x of answer.bindings)bindings.set(x.run,x)
  for(const x of answer.sources){
   if(sources.has(x.sample)&&JSON.stringify(sources.get(x.sample))!==JSON.stringify(x))
    throw Error('汇总期间原标注更新，请重新读取。')
   sources.set(x.sample,x)
  }
 }
 if(!alive())return
 for(const item of items)verify(item,bindings,sources)
 return {bindings,sources}
}
export function point(c,turn){
 const t=c?.turns.find(x=>x.turn===turn)
 if(!t||!c.state?.eligible||!c.state.stamp)throw Error('该轮没有可核验的实际投递。')
 return {c,t,pin:{run:c.run.id,stamp:c.state.stamp,turn},source:c.current?.id||'',judge:t.judge?.id||''}
}
export function semanticRef(link){
 return {sample:link.sample,fingerprint:link.fingerprint,pin:link.pin}
}
export function rebuild(s){
 const rows=s.loaded.map(({id,n})=>{
  const item=s.ctx.view.rows[n-1]
  if(!item||id!==rowId(item))throw Error('题次清单发生变化，请退出后重新核对。')
  verify(item,s.links.bindings,s.links.sources)
  return evaluatePair(item,s.links)
 })
 if(!s.initial)s.initial=new Set(rows.filter(r=>r.both).map(r=>r.id))
 if(!s.completed)s.completed=new Set(s.initial)
 for(const r of rows)if(r.both)s.completed.add(r.id)
 s.stats=coverage(rows,s.initial,s.completed)
 s.rows=new Map(rows.map(r=>[r.item.n,r]))
}
export function activePoint(s){
 const current=s.rows.get(s.n)
 return point(current.sides.find(x=>x.c.k===s.side)?.c,s.turn)
}
