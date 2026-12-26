import {chip,dialog,esc,modal} from '../../ui.js'
import {afterWindow,outcome} from './data.js'
import {continuation} from '../continuation.js'

// 只有两边都留有可定位的原始证据时，才按等待和直接接话分列，旧实录沿用原表。
function waitStats(calls){
 const waits=calls.filter(v=>v.scan.action==='WAIT'&&v.scan.required)
 if(!waits.length||waits.some(v=>!continuation(v.take.result)
    ||v.pair.versions.some(w=>!w.scan.required||w.scan.action!=='WAIT')))return null
 return ['A','B'].map(side=>{
  const turns=waits.filter(v=>v.side===side),all=calls.filter(v=>v.side===side)
  const direct=all.filter(v=>v.scan.action==='REPLY')
  const cues=turns.map(v=>continuation(v.take.result))
  const tally=(rows,type)=>rows.filter(v=>v.take.result?.verdict===type).length
  const count=rows=>tally(rows,'TIMELY')+' / '+rows.length
  return {wait:count(turns),share:tally(turns,'TIMELY')/turns.length,direct:direct.length?count(direct):'—',
   late:tally(all,'LATE'),silent:tally(all,'SILENT'),after:all.filter(afterWindow).length,joint:cues.reduce((n,c)=>n+c.joint,0),
   pause:cues.filter(c=>c.stage==='pause').length,speech:cues.filter(c=>c.stage==='speech').length}
 })
}

// 显示明确挂载的实验记录。整轮条件来自原报告，页面不按当前筛选重算或覆盖门槛。
export function experiment(desk){
 const {proof:p,job,calls}=desk
 const selected=new Map(calls.filter(v=>v.side==='B').map(v=>[v.id,v]))
 const groups=p.groups,gate=p.gate
 const items=p.details.map(d=>({...d,v:selected.get(d.id)}))
 if(items.length!==job.rows.length||new Set(items.map(i=>i.id)).size!==items.length||
    items.some(i=>!i.v||i.v.pair.versions.length!==2)||groups.length!==2)
  throw new Error('实测清单和原报告不匹配，请核对挂载')
 const risk=i=>['退步','修复','待核','仍失败'].indexOf(i.change)
 const rank=i=>risk(i)<0?4:risk(i)
 items.sort((a,b)=>rank(a)-rank(b)||a.v.pair.n-b.v.pair.n)
 const count=items.length,total=items.reduce((n,t)=>n+t.segments,0)
 const stages=[['客户原声',count+' 份'],['预标片段',total+' 个'],['时序用例',count+' 题'],['实播录音',calls.length+' 通']]
 const outcomeTag=d=>d==='退步'?'red':d==='修复'?'green':d==='保持'?'':'amber'
 const timing=v=>outcome(v)+(v.take.result.firstMs==null?'':' '+v.take.result.firstMs+' ms')
 const metric=(title,fn,values=groups)=>`<tr><th>${esc(title)}</th>${values.map(g=>'<td>'+esc(fn(g))+'</td>').join('')}</tr>`
 const headings=p.headings||['原生','加 ATD'],stats=waitStats(calls)
 const change=stats?+(100*(stats[1].share-stats[0].share)).toFixed(1):0
 const delta=change===0?'等待题按时率持平':'等待题按时率'+(change>0?'提高':'下降')+Math.abs(change)+' 个百分点'
 const issue=p.blocks.concat(p.pending)
 dialog('实测结果 · '+job.title,`<section id="ansResult">
   <div class="ansSteps">${stages.map(([label,value])=>`<div><small>${label}</small><strong>${esc(value)}</strong></div>`).join('')}</div>
   <p class="small">整轮数据，含筛选外通话。每份原声选一个目标片段。AI 辅助按同音轨旧记录核准时序，保留原候选，不确认逐字文本。</p>
   <div class="ansStudyGrid">
    <section><div class="spread"><h3>按原门槛核对时序</h3>${chip('B 版 · '+p.decision,p.decision==='不通过'?'red':'blue')}</div>
     <p>${stats?'<strong>'+esc(delta)+'</strong>。':''}${esc(issue.join('、')||'未触发阻断')}。</p>
     <table><thead><tr><th>同一批输入</th><th>A ${esc(headings[0])}</th><th>B ${esc(headings[1])}</th></tr></thead>
      <tbody>${metric('达标 / 独立输入',g=>g.worstPass+' / '+g.inputs)}
       ${stats?metric('等待后按时',g=>g.wait,stats)+metric('直接接话按时',g=>g.direct,stats):''}
       ${metric('抢答',g=>g.early+' 通')}
       ${stats?metric('停顿内 / 续说时',g=>g.pause+' / '+g.speech,stats)+metric('续说重叠合计',g=>g.joint+' ms',stats):''}
       ${stats?metric('迟答 / 窗内无声',g=>g.late+' / '+g.silent,stats):''}
       ${stats?.some(g=>g.after)?metric('其中窗后才有声',g=>g.after+' 通',stats):''}
       ${metric('执行失败',g=>g.failed+' 通')}
       ${metric('共同首声 P95',g=>g.p95==null?'—':g.p95+' ms')}
       ${metric('最大调度偏差',g=>g.lag==null?'—':g.lag+' ms')}</tbody></table>
     <p class="small">首声取两版都有计时的 ${esc(p.joint)} 个话轮。原门槛要求至少 ${esc(gate.minInputs)} 个独立输入、达标率不低于 ${esc(gate.passPct)}%、退步至多 ${esc(gate.regressions)} 题、首声 P95 增量不超过 ${esc(gate.latencyDeltaMs)} ms。</p>
     <p class="small">${esc(desk.context)} 初筛不参与时序计分。</p>
    </section>
    <section><h3>从标注听到实播</h3><p class="small">退步和修复排在前面。时间为客户片段终点，单位毫秒。</p>
     <div class="ansProofItems">${items.map((i,n)=>`<button type="button" data-proof="${n}">
       <span><b>${esc(i.v.pair.title)}</b>${chip(i.change,outcomeTag(i.change))}</span>
       <small>第 ${esc(i.index+1)} / ${esc(i.segments)} 段　预标 ${esc(i.proposed)} → 确认 ${esc(i.confirmed)}${i.until==null?'':' · 等待至 '+esc(i.until)}</small>
       <span>${i.v.pair.versions.map(v=>esc(v.side+' '+timing(v))).join('　→　')}<b>复听</b></span>
      </button>`).join('')}</div>
    </section>
   </div>
 </section>`,'listen')
 for(const b of modal.querySelectorAll('[data-proof]'))b.onclick=()=>{
  modal.close()
  if(desk.alive())desk.focus(items[Number(b.dataset.proof)].v)
 }
}
