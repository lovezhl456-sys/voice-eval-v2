import {esc,link} from '../../ui.js'
import {key} from './policies.js'

export function frameCount(w,scores){
 if(!scores)return 0
 const n=scores.series.get(key(w))?.length??0
 return w.kind==='pause'?Math.min(n,Math.floor((w.durationMs-1)/scores.step)):n
}

// 仅在用户展开时生成图和明细。续说前未触发时没有判停线，定位到冻结的续说起点。
export function frameView(w,policy,scores,hit,linked,slot){
 const count=frameCount(w,scores)
 if(!count)return ''
 const frames=scores.series.get(key(w))
 const span=count*scores.step
 const points=frames.slice(0,count).map((p,i)=>({p,ms:(i+1)*scores.step}))
 const boundary=hit.at??w.durationMs
 const extent=Math.max(boundary,span)
 const x=t=>6+224*t/extent,y=p=>59-52*p
 const marker=hit.at==null?'':`<path d="M${x(hit.at)} 3V62" stroke="var(--red)" stroke-width="2"/>`
 const spark=points.map(v=>`<circle cx="${x(v.ms)}" cy="${y(v.p)}" r="2.5" fill="${v.ms===hit.at&&hit.trigger==='score'?'var(--red)':'var(--accent)'}"><title>${v.ms} ms · ${(v.p*100).toFixed(2)}%</title></circle>`).join('')
 const detail=linked.flatMap(r=>[['A',r.a],[slot,r.b]].flatMap(([name,t])=>t?.take?[link('trace/'+t.take+'/1?ms='+(w.originMs+boundary),name+' 版定位',null,'text')]:[])).join('')
 const position=hit.at==null?'续说前未触发，定位至续说起点':hit.trigger==='timeout'?'红线为超时判停位置':'红线为分数触发位置'
 return `<svg viewBox="0 0 236 66" role="img" aria-label="按采样时间查看句末概率">
   <path d="M6 59H230 M6 7V59" fill="none" stroke="var(--line)"/>
   <path d="M6 ${y(policy.threshold)}H230" stroke-dasharray="4 3" stroke="var(--amber)"/>${marker}${spark}
  </svg><small>0 – ${extent} ms · 虚线为阈值 ${policy.threshold}，${position}</small>
  <div>${detail}</div>
  <div class="epFrameList">${points.map(v=>`<span>+${v.ms} ms　${esc((v.p*100).toFixed(2))}%${v.ms<policy.min?' · 仍在等待':v.ms===hit.at&&hit.trigger==='score'?' · 命中':v.ms>boundary?' · 判停后':''}</span>`).join('')}</div>
  <small>音轨跳转按冻结起点加相对毫秒定位，仅供核对，不代表线上实际判停。</small>`
}
