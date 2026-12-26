import {app,$,main,api,title,link,button,actions,rows,empty,esc,busy,go,fail,date} from '../ui.js'
import {waveform,bindWave} from '../shared/sound.js'
import {download} from '../shared/export.js'

let selected=null
const input=(name,label,value,limit)=>`<label>${label}<input name="${name}" required type="number" min="0" max="${limit}" value="${value}"></label>`
export async function replay(id,rev){
 if(!app.admin){main.innerHTML=empty('离线复演需要管理权限','解锁后处理本机录音。',button('unlock','管理授权'));return}
 const [log,report]=await Promise.all([api('replay'),id?api('replay/'+id):null])
 if(rev!==app.revision)return
 selected=report
 const cfg=report?.settings
 main.innerHTML=title('RTP 弱网复演','按抓包到达时刻和 RTP 时钟比较原声与缓冲后音频。全程离线，未拨号、未向网络发包。',link('validation/perturbation','同源干扰','wave')+link('validation/phone','电话验证','check')+link('phone','电话接入','phone'))+
 `<details class="panel pad" ${id?'':'open'}><summary>导入获授权的语音抓包</summary>
 <form id="pcapForm"><div class="labGrid"><label>实验名称<input name="title" required value="弱网复演" maxlength="120"></label>
 <label>经典 PCAP，IPv4 / UDP / PCMU 或 PCMA<input name="file" required type="file" accept=".pcap,.cap"></label>
 ${input('stream','音频流序号（按包数排序，从 0 开始）',cfg?.stream||0,127)}
 ${input('lossPct','模拟丢包 %',cfg?.lossPct??0,100)}${input('jitterMs','双向随机抖动上限 ms',cfg?.jitterMs??0,3000)}
 ${input('bufferMs','播放缓冲 ms',cfg?.bufferMs??80,5000)}${input('seed','随机种子',cfg?.seed??42,2147483647)}
 </div><p>单流最长 120 秒，文件不超过 16 MB。保留两份音轨和匿名包序列，原始文件仅在本次处理时读取。重试其他参数时请重新选择文件。</p>
 <label class="inline"><input name="authorized" type="checkbox" value="true" required>已确认有权处理录音并保存结果</label>
 <button class="primary">离线复演</button></form></details>`+
 (report?`<section class="panel pad"><div class="spread"><h2>复演结果 · 第 ${cfg.stream} 路</h2>${button('packetCSV','逐包 CSV')}</div>
 <p>${report.streams.map((s,i)=>i+' · '+s.codec+' '+s.count+' 包').join('　')}</p>
 <p>来源摘要 ${esc(report.sourceHash.slice(0,16))} · 种子 ${cfg.seed} · 丢包 ${cfg.lossPct}% · 抖动 ±${cfg.jitterMs} ms · 缓冲 ${cfg.bufferMs} ms</p>
 <div class="statGrid">${[['原始序号缺口',report.gaps],['模拟丢失',report.lost],['到达过晚',report.late],['乱序中按时接收',report.recovered+' / '+report.reordered]].map(([k,v])=>`<div><p>${k}</p><b class="bigValue">${v}</b></div>`).join('')}</div>
 <p>重复包 ${report.duplicate} 个 · 到达时间相对媒体时钟绝对偏差 P95 ${report.p95<0?'不可判':report.p95+' ms'}。缺包及超时位置留静音。</p>
 ${waveform([{name:'原声',id:report.reference},{name:'接收',id:report.received}])}
 <details><summary>前 200 个网络包</summary>${rows(['序号','发送 ms','原始到达','模拟到达','播放截止','结果'],report.packets.slice(0,200).map(p=>`<tr><td>${p.seq}</td><td>${p.sendMs}</td><td>${p.capturedMs}</td><td>${p.arrivalMs}</td><td>${p.deadlineMs}</td><td>${esc(p.state)}</td></tr>`).join(''),'labTable')}</details></section>`:'')+
 (log.length?`<section class="panel pad"><h2>复演历史</h2>${log.map(t=>`<div class="spread gap"><span>${esc(t.title)} · ${date(t.created)}</span>${link('replay/'+t.id,'打开结果')}</div>`).join('')}</section>`:'')
 $('#pcapForm').onsubmit=e=>{
  e.preventDefault();const data=new FormData(e.target)
  busy(e.submitter,async()=>{const v=await api('replay',data);go('replay/'+v.id)})
 }
 if(report)bindWave(main).catch(fail)
}
actions.packetCSV=()=>download('RTP逐包记录',[['编号','序列号','发送毫秒','抓包毫秒','模拟到达毫秒','截止毫秒','结果'],...selected.packets.map(p=>[p.number,p.seq,p.sendMs,p.capturedMs,p.arrivalMs,p.deadlineMs,p.state])],true)
