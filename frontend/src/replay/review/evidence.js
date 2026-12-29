import {esc,rows,outcomes} from '../../ui.js'
import {causes} from '../../analysis/playout/evidence.js'
import {counts,failures,modes,phase,scopes,steps} from '../labels.js'
import {btn,buildText,count,digest,frame,head,notice,stamp,stats,status,time} from '../ui.js'

const emptyNames={LEADING:'起始静音',WAITING:'等待下一包',FINISHED:'队列已空'}
const meter=b=>['enqueued','written','cleared','inFlight','pending'].map(k=>'<td>'+count(b?.[k])+'</td>').join('')
export function summary(side,index){
 const {entry:r,detail:d,access:a}=side,s=r.summary,t=s.total
 const p=d?.snapshot
 const warnings=[...s.gaps]
 if(s.omitted)warnings.push('缺步骤 '+s.omittedFrom+'–'+s.omittedThrough+'，共 '+s.omitted+' 项')
 if(d?.failure)warnings.push(failures[d.failure]||d.failure)
 if(d?.ignored.length)warnings.push(d.ignored.length+' 项未在封存前匹配到接收记录')
 if(r.note)warnings.push(r.note)
 const caption=(index==null?'':'局部列 '+(index+1)+' · ')+stamp(r)
 return `<article class="mr-result">
   <div class="spread"><h3>${esc(caption)}</h3>${status(r.outcome)}</div>
   <p>${esc(modes[r.mode])} · ${r.protocol} · ${esc(r.rules)} · ${esc(buildText(r.build))} · 证据 v${s.version}</p>
   <p class="mr-scope">${esc(scopes[a.scope])} · ${esc(a.reason)}</p>
   ${warnings.length?notice(warnings.join('。'),'warn'):''}
   ${stats([['排队峰值',count(s.peak),frame(s.peakFrame)],['实际写轨',count(t?.written)],['已清除',count(t?.cleared)],
    ['截止待播',count(t?.pending),t?time(t.pending/16):''],['在途峰值',count(s.maxInFlight)],['播放器补零',count(s.padding)]])}
   <p>${esc(causes[s.cause]||'截止原因未知')} · ${time(s.endMs)} · ${esc(outcomes[s.verdict]||s.verdict)} · 输入 ${digest(r.input)}</p>
   <details><summary>收发、代次和独立校验</summary>
   <div class="mr-facts">${facts(r,d,p)}${replies(p)}${transport(d)}${checks(r)}</div></details>
  </article>`
}
function facts(r,d,p){
 const s=r.summary
 return `<p>累计入队 ${count(s.total?.enqueued)} 点 · 截止在途 ${count(s.total?.inFlight)} 点 · 源 ${count(p?.sourceSamples)} 点 / ${count(p?.packets)} 包</p>
 <p>首次收包 ${frame(s.firstPacket)} · 首次写入 ${frame(s.firstWrite)} · 录音首声 ${frame(s.firstVoice)}</p>
 <p>回答中首次空取 ${frame(s.firstEmpty)} · 恢复 ${frame(s.resumed)}</p>
 <small>程序 ${esc(r.build.digest)} · ${esc(r.build.platform)} · Java ${esc(r.build.java)}</small>
 <small>输入 ${esc(r.input)} · 过程步骤 ${esc(s.stepHash)} · 助手轨 ${esc(s.pcmHash)}</small>
 <small>证据 ${esc(r.fingerprint||'缺失')} · ${count(r.bytes)} B · ${count(s.operations)} 步</small>`
}
function replies(p){
 if(!p)return notice('无计量快照，不推测是否已播完。')
 const list=p.replies.map(x=>`<tr><td>${x.turn??'—'} / ${x.generation}</td>
  <td>${x.cancelled?'取消 '+time(x.cancelMs):x.ended?'结束 '+time(x.endMs):'未见结束'}</td>${meter(x.samples)}</tr>`)
 if(p.unassigned?.enqueued)list.push('<tr><td>未归属</td><td>无法确认</td>'+meter(p.unassigned)+'</tr>')
 return (list.length?rows(['话轮 / 代次','状态','入队','实写','清除','在途','待播'],list.join('')):'')+
  '<small>无法归属 '+count(p.anonymousEvents)+' 次 · 过滤 '+count(p.filteredPackets)+' 包 · 解码失败 '+count(p.invalidPackets)+' 包 · 可核拒收 '+count(p.rejectedSamples)+' 点</small>'
}
function jitter(wire){
 const values=wire.frameUs.slice(1).map((end,i)=>Math.abs((end-wire.frameUs[i])-20000)/1000).sort((a,b)=>a-b)
 if(!values.length)return '实收帧不足，不能计算抖动'
 const q=ratio=>{
  const position=(values.length-1)*ratio,lo=Math.floor(position),hi=Math.ceil(position)
  return (values[lo]+(values[hi]-values[lo])*(position-lo)).toFixed(3)
 }
 return '源实收帧间隔与 20 ms 的绝对差，P50 '+q(.5)+'，P95 '+q(.95)+'，最大 '+q(1)+' ms，共 '+values.length+' 个间隔。'
}
function transport(d){
 const wire=d?.transport
 if(!wire)return d?notice('虚拟时钟仅验证逻辑顺序，不提供真实网络性能结论。'):''
 const response=wire.acknowledged==null?'协议无确认':wire.acknowledged?'已确认':'未确认'
 return `<p>上行排队 ${wire.enqueued} 帧 · 写出 ${wire.written} · 源实收 ${wire.received} · 缺口 ${wire.gaps} · ${wire.terminal?'源已收到关闭':'未核实关闭'} · ${response}</p>
 <p>最大送帧滞后 ${time(d.observation?.lagMs)} · 源端与接收端使用各自的相对时钟。</p><p>${jitter(wire)}</p>
 ${rows(['源序号','源侧上行帧','源发出 μs','接收 μs','实际处理','分片'],wire.sent.map(x=>{
  const y=d.received.find(z=>z.seq===x.seq)
  return `<tr><td>${x.seq}</td><td>${x.frame}</td><td>${x.elapsedUs}</td><td>${y?.elapsedUs??'未知'}</td>
    <td>${y?y.frame+' · '+phase[y.phase]:'未知'}</td><td>${y?.fragments??'—'}</td></tr>`
 }).join(''),'mr-scroll')}`
}
function checks(r){
 if(!r.checks?.length)return '<p>'+(r.summary.gaps.length||!r.bytes?'仅核对已有证据，缺失部分不作结论。':'独立核算未发现样点差异。')+'</p>'
 return rows(['步骤','帧','字段','预期','实测'],r.checks.map(x=>
  `<tr><td>${x.step}</td><td>${x.frame}</td><td>${esc(x.field)}</td><td>${esc(x.expected)}</td><td>${esc(x.actual)}</td></tr>`).join(''))
}
export function checkpoint(step,next){
 const values=step?{...step.balance,padding:step.padding}:{enqueued:0,written:0,cleared:0,inFlight:0,pending:0,padding:0}
 const marker=step?'步骤 '+step.seq+' · '+steps[step.action]+' · 话轮 '+step.turn+' / 输入代次 '+(step.generation||'未编号'):'从头开始'
 return '<strong>'+esc(marker)+'</strong><small>下一步 '+(next?esc(steps[next.action])+' · '+frame(next.frame):'已到记录末尾')+
  '</small>'+stats(Object.entries(counts).map(([key,label])=>[label,count(values[key])]))
}
export function eventTable(group,side,step,index){
 if(!group.length)return notice('该侧在当前帧没有操作，不补造事件。')
 const selected=Math.max(0,group.findIndex(e=>e.seq===step))
 const from=Math.floor(selected/32)*32
 const controls=(from?btn('point:'+side+':'+group[from-1].seq,'前 32 步','text'):'')+
  (group.length>from+32?btn('point:'+side+':'+group[from+32].seq,'后 32 步','text'):'')
 const cells=group.slice(from,from+32).map(s=>{
  const sharing=s.shares.map(x=>'计量代 '+x.generation+' × '+x.samples).join('、')
  const label=s.sourceSeq?'源 #'+s.sourceSeq+(s.packet?' · 包 '+s.packet+' · '+s.sourceSamples+' → '+s.converted:''):sharing||emptyNames[s.empty]||''
  return `<tr class="${s.seq===step?'mr-current':''}"><td>${btn('point:'+side+':'+s.seq,'#'+s.seq,'text')}</td>
   <td>${esc(steps[s.action])}<small>${phase[s.phase]} · 代 ${s.generation||'—'}${s.accepted?'':' · 未接受'}</small><small>${esc(label)}</small></td>
   <td>${count(s.balance.pending)}</td><td>${count(s.balance.inFlight)}</td><td>${count(s.balance.written)}</td>
   <td>${count(s.balance.cleared)}</td><td>${count(s.padding)}</td></tr>`
 }).join('')
 return rows(['步骤','操作与来源','待播','在途','实写','清除','补零'],cells,'mr-small')+controls
}
