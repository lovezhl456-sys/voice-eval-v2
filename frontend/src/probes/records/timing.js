import {esc,btn,code,note,pair,ms,sec,stamp,label} from '../common.js'

// 所有阶段使用同一媒体原点。界面从第 1 帧开始编号，挂断单列，不添加虚拟音频帧。
const stages={DISPATCH:'派发检查',BEFORE_WRITE:'写入前检查',AFTER_WRITE:'写出后留证',PLANNED_BYE:'计划挂断',BYE:'请求挂断'}
const clocks={DARWIN_DEADLINE:'macOS 时限调度',DARWIN_TIMER:'macOS 精确定时器',JAVA_KQUEUE:'Java 分段等待',
 JAVA_PARK:'Java 单调时钟',JAVA_SPIN:'Java 主动等待',JAVA_FALLBACK:'Java 后备等待',NOT_STARTED:'未启动'}
const timingMs=u=>u==null?'未知':(u/1000).toFixed(3)+' ms'
const at=u=>u==null?'未知':u<0?'未执行':u+' μs'
const time=(value,zone)=>value==null?'未知':stamp(value,zone)+'.'+String(value%1000).padStart(3,'0')
const frameName=s=>s?.frameIndex==null?'':'第 '+(s.frameIndex+1)+' 帧'
const isBye=s=>s?.stage==='PLANNED_BYE'||s?.stage==='BYE'
const stageName=s=>stages[s?.stage]||(s?.written===false?'写入前':'阶段未知')

export function stopText(s){
 const where=isBye(s)?stageName(s):[frameName(s),stageName(s)].filter(Boolean).join(' · ')
 return where+' · 触发偏差 '+timingMs(s.lagUs)
}
export function rowTiming(c){
 if(c.delivery!=='LATE')return ''
 const s=c.timing?.stop
 return '<small class="p-row-late" title="'+esc(s?stopText(s):c.notice)+'">'+
  esc((isBye(s)?'挂断':s?.written===true?'写后':s?.written===false?'写前':'触发')+' '+timingMs(s?.lagUs))+'</small>'
}

function stepText(steps,index){
 if(index==null)return ''
 const step=steps?.find(x=>x.from<=index&&index<x.until)
 if(!step)return ''
 const name=step.type==='PLAY'?'第 '+step.index+' 句':step.type==='SILENCE'?'静默段':'尾部留听'
 return name+'已发 '+step.sent+'/'+(step.until-step.from)+' 帧 · '
}
export function timingNotice({call:c,report:r,tracks}){
 const t=c.timing||r?.timing
 let html=''
 if(c.delivery==='LATE'){
  const s=t?.stop
  const title=s?stepText(r?.checks?.steps,s.frameIndex)+stopText(s):'触发阶段和偏差未知'
  const remaining='已发 '+c.sent+' 帧，未发 '+(c.total-c.sent)+' 帧'
  const origin=s?.plannedUs
  const cue=origin==null?null:Math.max(0,origin/1000-2000)
  const canPlay=cue!=null&&tracks.some(track=>['READY','PARTIAL'].includes(track.state)&&track.samples/16>cue)
  const last=c.sent?' · 实发最大偏差 '+timingMs(t?.maxLagUs):''
  const stop=isBye(s)?'，主叫帧已发完':s?.written===true?'，本帧已写出':s?.written===false?'，本帧未写出':''
  html='<div class="p-note amber" data-timing-stop><strong>本机时序越限 · '+esc(title)+'</strong>'+
   '<div>'+esc(remaining+stop+last)+'</div>'+
   (cue!=null?'<div class="buttons">'+code(sec(origin/1000)+' 边界')+
    (canPlay?btn('seek:'+cue,'从边界前 2 秒听','text','ear'):'')+'</div>':'')+'</div>'
 }
 if(c.notice&&(!t?.stop||t.legacy||c.delivery!=='LATE'))html+=note(c.notice,'amber')
 if(t?.clock==='JAVA_SPIN')html+=note('本通使用 Java 主动等待，占用较多 CPU。时序稳定性需按该策略单独验证。')
 else if(t?.clock==='JAVA_KQUEUE')html+=note('本通使用 Java 分段等待。主机繁忙时仍可能越限，需单独核对本通的实发偏差与保护记录。')
 else if(t?.clock&&t.clock!=='NOT_STARTED'&&t.clock!=='DARWIN_DEADLINE')
  html+=note('本通使用'+(clocks[t.clock]||'其他时钟策略')+'，未使用 macOS 时限调度。')
 return html
}

function stopFacts(summary){
 const s=summary.stop
 if(!s)return ''
 const write=isBye(s)?'不涉及写包':s.written==null?'未知':s.written?'已写出':'未写出'
 return '<h3>越限触发'+(summary.legacy?' · 据旧报告与事件':'')+'</h3><dl class="p-facts" data-stop-facts>'+
  pair('阶段',stageName(s))+pair('保护边界',isBye(s)?'挂断':frameName(s)||'未知')+pair('本帧状态',write)+
  pair('计划时点',at(s.plannedUs))+pair('判定时点',at(s.decisionUs))+pair('触发偏差',timingMs(s.lagUs))+
  pair('触发时已发',s.sent+' 帧')+pair('触发时钟',clocks[s.clock]||'未知')+pair('保护阈值',s.guardMs==null?'未知':ms(s.guardMs))+'</dl>'
}

// 只在“时间点”打开时读取所选一帧，最多展示一个尚未写出的保护边界。
function frameCount(c,t){
 const index=c.timing?.stop?.frameIndex
 return Math.min(c.total,Math.max(t.sentUs.length,index==null?0:index+1))
}
function receiveFacts(trace,i){
 if(!trace)return ''
 const list=[]
 for(let k=0;k<trace.boundary.length;k++){
  if(trace.boundary[k]!==i)continue
  const result=['来源不符','格式不符','未落槽','解码成功'][trace.outcome[k]]||'未知'
  const seq=trace.sequence[k]<0?'未知':trace.sequence[k]
  list.push(pair('实收序号 '+seq+' · '+result,
   '读包 '+at(trace.readStartUs[k])+' 至 '+at(trace.readEndUs[k])+
   (trace.decodeStartUs[k]<0?'':'，解析解码 '+at(trace.decodeStartUs[k])+' 至 '+at(trace.decodeEndUs[k]))))
 }
 return list.join('')
}
function clockFacts(t,i){
 const timer=t.timer,evidence=t.receipts
 if(!timer)return ''
 const n=timer.waits[i],selections=timer.selections?.[i]
 const waiting=n?pair('末次内核等待',at(timer.enteredUs[i])+' 至 '+at(timer.returnedUs[i]))+
  pair('恢复 Java',at(timer.resumedUs[i])):''
 const setup=evidence?.prepareNs[i]
 return (setup==null?'':pair('准备耗时',setup+' ns'))+pair('本机定时器等待次数',n??'未知')+waiting+
  (selections?pair('Java 选择器等待次数',selections)+pair('末次选择器等待',at(timer.selectedUs[i])+' 至 '+at(timer.selectReturnedUs[i])):'')
}
function frameFacts(t,i){
 const sent=t.sentUs[i]
 const planned=i*20000
 return pair('原计划',at(planned))+clockFacts(t,i)+pair('唤醒',at(t.wakeUs?.[i]))+
  pair(t.rxTrace?'取收音快照':'进入收音',at(t.receiveUs?.[i]))+pair('开始观测',at(t.observeUs?.[i]))+pair('观测返回',at(t.readyUs?.[i]))+
  pair('派发检查',at(t.dispatchUs?.[i]))+pair('写入前',at(t.beforeWriteUs?.[i]))+
  pair('UDP 写出返回',sent==null?'未写出':at(t.handedOffUs?.[i]))+
  (sent!=null&&t.receipts?pair('PCM 留存',at(t.receipts.pcmUs[i]))+pair('载荷留存',at(t.receipts.payloadUs[i])):'')+
  pair('写后留证',sent==null?'未写出':at(sent))+
  pair('实发偏差',sent==null?'未纳入实发分布':timingMs(sent-planned))+
  (t.rxTrace?receiveFacts(t.rxTrace,i)||pair('已发 '+i+' 帧时','无非空读包明细'):'')
}
export function bindFrames(area,{call:c,report:r},view){
 const input=area.querySelector('[data-frame-select]')
 if(!input)return
 const facts=area.querySelector('[data-frame-facts]'),t=r.timing
 function display(n){
  view.frame=n
  input.value=n
  facts.innerHTML=frameFacts(t,n-1)
 }
 const stop=c.timing?.stop
 const focus=stop?.frameIndex==null?Number(input.max):stop.frameIndex+1
 display(Math.min(Number(input.max),Math.max(1,view.frame||focus)))
 input.oninput=()=>{if(input.value&&input.validity.valid)display(input.valueAsNumber)}
 input.onchange=()=>display(view.frame)
 const locate=area.querySelector('[data-frame-locate]')
 if(locate)locate.onclick=()=>display(focus)
}
export function measurements({call:c,binding:b,report:r}){
 const zone=b.zone
 const head='<dl class="p-facts">'+pair('原定拨出 · '+zone,time(c.dueMs,zone))+pair('实际拨出',time(c.dialMs,zone))+
  pair('拨出启动偏差',c.dialMs!=null?ms(c.dialMs-c.dueMs):'未知')+'</dl>'
 if(!r?.timing)return head+'<p>没有足够的媒体证据。</p>'
 const rx=r.rx,t=r.timing,summary=c.timing||t
 const count=frameCount(c,t)
 // 收尾阶段读到的末包也应可核对，单列实际已发数量，不把挂断编码成额外发送帧。
 const tail=t.rxTrace&&count===c.sent?receiveFacts(t.rxTrace,c.sent):''
 return head+stopFacts(summary)+
  '<h3>实发与拆线</h3><dl class="p-facts">'+pair('媒体起点',time(r.originMs,zone))+
  pair('ACK 至媒体起点',at(summary.ackToOriginUs))+pair('首帧启动偏差',at(summary.startLagUs))+
  pair('媒体时钟',clocks[summary.clock]||'未知')+pair('迟到保护',summary.guardMs==null?'未知':ms(summary.guardMs))+
  pair('实发越限帧',t.sentUs.length?summary.overGuard??'未知':'无帧')+
  pair('实发 P95 / P99 / 最大偏差',t.sentUs.length?[summary.p95LagUs,summary.p99LagUs,summary.maxLagUs].map(at).join(' / '):'无帧')+
  pair('请求挂断',at(summary.hangupUs))+pair('BYE 写出',at(summary.byeSentUs))+pair('释放',label(r.release))+'</dl>'+
  (count?'<div class="p-frame-heading"><label>第 <input type="number" aria-label="核对帧号" data-frame-select min="1" max="'+count+'" step="1"> 帧 / '+c.total+' 帧</label>'+
   (summary.stop?.frameIndex!=null?'<button type="button" class="text" data-frame-locate>定位触发帧</button>':'')+
   '</div><p class="small">相对媒体起点，单位微秒。实发偏差以写后留证计时，未写出的帧不进入分布。</p>'+
   (t.rxTrace?'<p class="small">独立收音线程，读包按当时实发数归组，与送帧并行。第 N 帧下列出已发 N−1 帧时读取的包。</p>':'')+
   '<dl class="p-facts" data-frame-facts aria-live="polite"></dl>':'')+
  (tail?'<details><summary>收尾读包 · 已发 '+c.sent+' 帧</summary><dl class="p-facts">'+tail+'</dl></details>':'')+
  '<h3>接收与观测</h3><dl class="p-facts">'+pair('首个 RTP',ms(rx.firstPacketMs))+pair('首次解码',ms(rx.firstDecodedMs))+
  pair('首次有效声',ms(rx.firstVoiceMs))+pair('早期包',rx.early)+pair('实收 / 解码',rx.packets+' / '+rx.decoded)+pair('来源不符 / 无效',rx.untrusted+' / '+rx.invalid)+
  pair('序号缺口 / 回补',rx.gaps+' / '+rx.recovered)+pair('最终序号缺失',rx.missing)+
  (t.rxTrace?pair('单次非空读包最长',t.rxTrace.maxReadNs+' ns')+pair('单包解析解码最长',t.rxTrace.maxDecodeNs+' ns')+
   pair('明细达到上限后省略',t.rxTrace.omitted+' 包'):'')+'</dl>'+
  '<p>'+esc(r.checks.rule)+'</p>'+r.checks.steps.map(s=>'<div class="p-line">'+code(sec(s.from*20))+'<span>'+({PLAY:'播放 '+s.index,SILENCE:'静默',LISTEN:'尾部留听',HANGUP:'计划挂断'}[s.type])+' · '+s.sent+' 帧 · '+label(s.evidence)+
   (s.actualUs!=null?' · 首帧 '+(s.actualUs/1000).toFixed(2)+' ms · 末帧 '+(s.lastUs/1000).toFixed(2)+' ms':'')+
   (s.firstRemoteMs==null?'':' · 有声 '+ms(s.firstRemoteMs))+'</span></div>').join('')
}
