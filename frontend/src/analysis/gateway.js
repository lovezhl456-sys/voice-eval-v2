import {esc,millis} from '../ui.js'
import {continuation,waitSummary,grounded} from './continuation.js'

// 同一批次的网关处理、客户端调度、真实首声分开列示。未上报某类事件不能推断它从未发生。
export function evidence(result){
 const events=result?.events||[]
 const trace=events.filter(e=>e.type.startsWith('realtime.'))
 const pause=continuation(result)
 if(!trace.length&&!pause)return ''
 const first=type=>trace.find(e=>e.type==='realtime.'+type)
 const wait=first('idle'),timeout=first('unsent')
 const packet=first('chunk'),gate=first('gate.wait'),revoked=first('gate.revoked')
 const opened=first('gate.open'),ready=first('responding')
 const flag=trace.find(e=>e.type==='realtime.release')
 const tips=[]
 if(pause)tips.push(waitSummary(result))
 if(grounded(result))tips.push('已复核整句 · 对象和条件需听实播确认')
 if(first('gate.clarify'))tips.push('改用追问 · 需核对是否有必要澄清')
 if(timeout)tips.push('等待超时，未送音')
 if(first('gate.timeout'))tips.push('等待开口许可超时')
 if(first('gate.spent'))tips.push('同一话轮的额外草稿未播出')
 if(result.verdict==='SILENT'){
  if(result.answer)tips.push('有回答文字，观察窗内未检出实播')
  else if(revoked)tips.push('观察窗内无实播，曾撤回待播音频')
  else if(gate&&!opened)tips.push('曾等待开口许可，未见放行记录')
  else if(packet)tips.push('下行音频已到达，观察窗内未检出实播')
  else if(ready)tips.push('已开始生成，观察窗内未见下行音频')
  else tips.push('观察窗内未检出助手起声')
 }
 if(flag)tips.push('请核对会话关闭')
 const detail=trace.filter(e=>!['realtime.ready','realtime.ended'].includes(e.type))
 if(pause){
  detail.push({ms:pause.start,text:'客户进入停顿'},{ms:pause.until,text:'客户继续说话'},{ms:pause.end,text:'本次核对的续说终点'})
  if(pause.first!=null)detail.push({ms:pause.first,text:'助手音轨首次检出有效声音'})
  if(pause.focus!=null&&pause.focus!==pause.first)detail.push({ms:pause.focus,text:'本题的抢答判定点'})
  detail.sort((a,b)=>a.ms-b.ms)
 }
 if(!tips.length&&!detail.length)return ''
 const items=detail.map(e=>`<li><span>${['realtime.idle','realtime.unsent','realtime.setup','realtime.preload','realtime.probe.reused'].includes(e.type)?'通话前':millis(e.ms)}</span>${esc(e.text)}</li>`).join('')
 return `<details class="gatewayEvidence"><summary>${esc(tips.join(' · ')||(wait?wait.text:'查看网关事件'))}</summary>
  <p>通前等待不计入接话时间。网关事件按工作台收到消息的时刻标记。${pause?'客户位置和助手起声来自本题的标注与音轨。':''}媒体调度最大偏差 ${millis(result.lagMs)}。</p>
  ${items?`<ol>${items}</ol>`:'<p>这通录音未留存更细的网关事件，请结合音轨复听。</p>'}</details>`
}
