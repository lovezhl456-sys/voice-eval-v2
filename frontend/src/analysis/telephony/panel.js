import {chip,esc,icon,link} from '../../ui.js'
import {download} from '../../shared/export.js'
import {clockValue,clocks,codecName,counters,durations,exportRows,findings,known,sideName,telephoneEvidence} from './evidence.js'

function clockChart(clock,values){
 const maximum=Math.max(1,...clock.events.map(([key])=>known(values[key])?values[key]:0))
 const marks=clock.events.map(([key,name])=>{
  const time=values[key]
  const marker=known(time)?`<i style="width:${100*time/maximum}%"></i>`:''
  return `<div class="telMark" data-clock-event="${key}">
   <span>${name}</span><div aria-hidden="true">${marker}</div><b>${clockValue(time)}</b>
  </div>`
 }).join('')
 return `<section class="telClock ${clock.key}"><div class="spread"><h3>${clock.title}</h3><small>${clock.basis}</small></div>
  ${marks}</section>`
}

function packetGrid(packets){
 const counts=counters.map(([key,label])=>{
  const value=packets[key]
  const warning=['invalid','gaps','unclassified','afterBye'].includes(key)&&value>0
  return `<div data-packets="${key}"><small>${label}</small>
   <b class="${warning?'telWarning':''}">${known(value)?value:'—'}</b></div>`
 }).join('')
 return `<div class="spread"><h3>收发与包序</h3><small>单位为包，缺口不能直接算作丢包。</small></div>
 <div class="telCounts">${counts}</div>
 <details class="telNotes"><summary>如何理解这些计数</summary>
  <p>收到包含无效包，只有采纳解码的包进入原接收流程。回补只记录后来补齐的序号，已丢弃的声音不会补播。</p>
  <p>回补时比最高序号落后 1 至 2 个记为乱序，至少 3 个记为迟到。最近 256 个序号内识别重复，超出有效范围时单列为无法归类。序号从 65535 回到 0 属正常回绕。</p>
  <p>实通不为统计而延长收包时间。挂断后收到的包数为「—」时，无法判断对端是否已停止发送。</p>
 </details>`
}

function legPanel(leg){
 const {tone,notes,audible}=findings(leg)
 const explanation=notes.length?notes.join(' · '):'信令、解码和起声均有记录'
 const stats=durations(leg).map(([label,ms,sameTick])=>`<div><small>${label}</small><strong>${ms===0?sameTick:clockValue(ms)}</strong></div>`).join('')
 return `<div class="telFinding">
   ${chip(audible?'检出有效声':'未见有效声',tone)}<span>${esc(explanation)}</span>
   <small>${esc(sideName(leg))} · ${esc(codecName(leg))}</small>
  </div>
  <div class="telDelays">${stats}</div>
  <div class="telCharts">${clocks.map(clock=>clockChart(clock,leg[clock.key])).join('')}</div>
  <p class="telBoundary">两图的零点和刻度独立。媒体每帧 20 ms。「—」表示缺少证据。有效声指本侧解码音频达到音量阈值，不能据此推断对端听感或单向网络时延。</p>
  ${packetGrid(leg.packets)}`
}

function missingEvidence({legacy,relevant}){
 let message='未找到这通录音的 SIP 或 RTP 证据。请从电话回放或来电记录中选择。'
 if(relevant){
  const prefix=legacy?'保留了 '+legacy+' 条电话事件。':'只保留了电话来源。'
  message=prefix+'缺少分侧时钟和逐包统计，无法从旧记录补算握手、解码或停流时间。'
 }
 return `<div class="telAbsent"><h3>暂无分侧证据</h3><p>${message}</p></div>`
}

export function mountEvidence(root,evidence,synthetic=false){
 const {legs}=evidence
 if(!legs.length){
  root.innerHTML=missingEvidence(evidence)
  return
 }
 const controls=legs.map((leg,i)=>`<button type="button" data-leg="${i}" aria-pressed="${i===0}">${esc(sideName(leg))}</button>`).join('')
 root.innerHTML=`<div class="spread telLegs">
  ${legs.length>1?'<div role="group" aria-label="切换观测侧">'+controls+'</div>':'<h3>本侧接收证据</h3>'}
  <button class="text" type="button" data-tel-export>${icon('jobs',15)}导出脱敏统计</button>
 </div><div data-leg-body aria-live="polite">${legPanel(legs[0])}</div>`
 const buttons=[...root.querySelectorAll('[data-leg]')]
 for(const button of buttons)button.onclick=()=>{
  for(const b of buttons)b.setAttribute('aria-pressed',String(b===button))
  root.querySelector('[data-leg-body]').innerHTML=legPanel(legs[Number(button.dataset.leg)])
 }
 root.querySelector('[data-tel-export]').onclick=()=>download(synthetic?'合成包验证':'电话观测',exportRows(legs),true)
}

// 时间轴仅在用户展开时创建图表。没有电话证据的直接回放不展示空电话面板。
export function attachTelephone(root,call){
 const evidence=telephoneEvidence(call)
 if(!evidence.relevant)return
 const block=document.createElement('details')
 block.className='panel telInline'
 const coverage=evidence.legs.length?evidence.legs.length+' 个观测侧':'历史记录 · 缺少分侧计时'
 block.innerHTML=`<summary>电话信令与媒体　${chip(coverage,'blue')}</summary>
  <div data-tel-detail></div><div class="buttons">${link('validation/phone/'+call.id,'在电话验证中打开','arrow','text')}</div>`
 block.ontoggle=()=>{
  if(!block.open)return
  block.ontoggle=null
  mountEvidence(block.querySelector('[data-tel-detail]'),evidence)
 }
 root.querySelector('.traceMain').after(block)
}
