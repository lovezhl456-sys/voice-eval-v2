// 报告、单通和下载共用同一组白名单。不从忙碌、能量或截止原因推算队列余量。
export const causes={LIMIT:'达到采集上限',SETTLED:'已留足静音',SILENT:'未检出首声',WINDOW:'观察窗结束',
 QUIET:'静音结束',HOLD:'等待观察结束',NO_VOICE:'未检出首声',ERROR:'采集中断',STOPPED:'主动停止'}
export const clearNames={CANCEL:'取消',REPLACE:'替换',BUFFER_CLEAR:'清空缓冲'}
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null
const tag=x=>Number.isInteger(x)&&x>0&&x<=128?x:null
const moment=(x,end)=>count(x)!=null&&end!=null&&x<=end?x:null
const boundary=x=>count(x)!=null&&x%20===0?x:null
const codes=['enqueued','written','cleared','pending','inFlight']
function balance(raw){
 if(!raw||codes.some(k=>count(raw[k])==null))return null
 const {enqueued,written,cleared,pending,inFlight}=raw
 if(enqueued!==written+cleared+pending+inFlight)return null
 return {enqueued,written,cleared,pending,inFlight}
}

function legacy(result,missing){
 const trace=result?.trace
 const signal=result?.events?.find(e=>['label.capture.LIMIT','label.capture.SILENT','label.capture.SETTLED'].includes(e.type))
 const cause=signal?.type.slice(14)??null
 const ends=trace?.points?.filter(p=>p.stage==='response'&&p.event==='end'&&p.status==='observed'&&p.clock==='media')||[]
 const cancelled=trace?.points?.some(p=>p.stage==='response'&&p.event==='cancel'&&p.status==='cancelled')
 const gap=missing||(result?.verdict==='ERROR'?'执行失败，未取得队列计量':
  trace?.observer&&trace.observer!=='direct'?'当前来源未测量本机播放队列':'原记录缺少队列计量')
 const end=boundary(signal?.ms)
 return {version:null,transport:null,endMs:end>0&&end===result?.durationMs?end:null,cause,total:null,
  response:ends.length===1&&!cancelled?'OBSERVED':ends.length||cancelled?'PARTIAL':'UNKNOWN',
  responseMs:ends.length===1&&!cancelled?count(ends[0].ms):null,gaps:[gap]}
}

// 异常可能发生在客户帧写入之后、助手帧写入之前。只允许有样点支持的已写前缀。
function cutoff(raw,cause,track,total,padding,gaps){
 const end=boundary(raw.endMs)
 const partial=cause==='ERROR'||cause==='STOPPED'
 if(!cause)gaps.push('采集原因未知')
 if(end==null)gaps.push('截止时间缺失或不在整帧边界')
 else if(track==null||end>track||!partial&&(end===0||end!==track))
  gaps.push('截止与录音时长不符')
 else if(partial&&(!total||padding==null||total.written+padding!==end*16))
  gaps.push('中断前的写轨量无法核对截止位置')
 else return end
 return null
}

// 触发者须有本通对应的撤回事件。受影响的样点仍按各自的入队代次统计。
function removals(raw,list,until,gaps){
 if(!Array.isArray(raw.removals))return []
 const known=new Map(list.map(item=>[item.generation,item]))
 return raw.removals.slice(0,64).map(c=>{
  const ms=moment(c?.ms,until),trigger=known.get(tag(c?.generation))
  const confirmed=trigger?.cancelled&&ms!=null&&trigger.cancelMs===ms&&
   (trigger.startMs==null||trigger.startMs<=ms)
  if(!confirmed)gaps.push(c?.generation==null?'清除触发代次缺失':'清除触发代次与本通撤回记录不符')
  return {ms,cause:Object.hasOwn(clearNames,c?.cause)?c.cause:null,
   generation:confirmed?trigger.generation:null,samples:count(c?.samples)}
 })
}

function replies(raw,endMs,total,gaps){
 if(!Array.isArray(raw.replies)||raw.replies.length>128){
  gaps.push('回答代次明细缺失')
  return []
 }
 const seen=new Set(),list=[]
 for(const e of raw.replies){
  const generation=tag(e?.generation)
  const samples=balance(e?.samples)
  if(!generation||!samples||seen.has(generation)||typeof e.ended!=='boolean'||typeof e.cancelled!=='boolean'){
   gaps.push('代次或样点明细不全')
   return []
  }
  seen.add(generation)
  const turn=tag(e.turn),startMs=moment(e.startMs,endMs),end=moment(e.endMs,endMs),cancel=moment(e.cancelMs,endMs)
  if(!turn||startMs==null)gaps.push('部分回答缺少开始或话轮依据')
  if(e.ended&&end==null||e.cancelled&&cancel==null)gaps.push('部分事件时间未知')
  list.push({turn,generation,startMs,endMs:e.ended?end:null,cancelMs:e.cancelled?cancel:null,
   ended:e.ended,cancelled:e.cancelled,samples})
 }
 const other=balance(raw.unassigned)
 if(!other||total&&codes.some(k=>list.reduce((n,r)=>n+r.samples[k],other[k])!==total[k])){
  gaps.push('代次明细与通话总量无法核对')
  return []
 }
 if(other.enqueued||raw.anonymousEvents)gaps.push('部分音频或事件不能归属到回答')
 return list
}

export function playout(result){
 const trace=result?.trace,raw=trace?.playout
 if(!raw)return legacy(result)
 if(raw.version!==1)return legacy(result,'不支持此计量版本')
 if(trace.observer!=='direct'||!['STREAM','FISH'].includes(raw.transport)||
    raw.rate!==16000||raw.frameSamples!==320||raw.sourceRate!==24000)return legacy(result,'来源或采样率无法核对')
 const gaps=[]
 const cause=Object.hasOwn(causes,raw.cause)?raw.cause:null
 const padding=count(raw.padding),sourceSamples=count(raw.sourceSamples)
 const packets=count(raw.packets),rejectedSamples=count(raw.rejectedSamples)
 const invalidPackets=count(raw.invalidPackets),filteredPackets=count(raw.filteredPackets)
 let total=balance(raw.total)
 const track=boundary(result.durationMs)
 const endMs=cutoff(raw,cause,track,total,padding,gaps)
 const until=endMs??track
 if(!total)gaps.push('队列计量缺失或样点不守恒')
 if(total&&(endMs==null||padding==null||total.written+padding!==endMs*16)){
  gaps.push('样点与助手轨长度无法核对')
  total=null
 }
 if([sourceSamples,packets,invalidPackets,filteredPackets,rejectedSamples].includes(null))gaps.push('接收量证据不全')
 else if(total&&(total.enqueued+rejectedSamples>Math.floor(sourceSamples*2/3)||
         sourceSamples*2-(total.enqueued+rejectedSamples)*3>packets*2)){
  gaps.push('源样点与逐包转换量无法核对')
  total=null
 }
 if(invalidPackets)gaps.push('部分音频包解码失败')
 if(filteredPackets)gaps.push('取消后有包未解码')
 if(rejectedSamples)gaps.push('有转换后未入队的音频')
 if(total?.inFlight)gaps.push('有取出后未确认写入的样点')
 if(cause==='ERROR'||cause==='STOPPED')gaps.push('仅计至最后已写帧')
 if(result.events?.some(e=>e.type==='stream.release'))gaps.push('上行收尾写入未确认')
 if(trace.dropped||trace.legacyDropped)gaps.push('部分追踪缺失或无法归属')
 const list=replies(raw,until,total,gaps)
 const omittedRemovals=count(raw.omittedRemovals)
 const cleared=removals(raw,list,until,gaps)
 if(omittedRemovals!==0||!Array.isArray(raw.removals)||raw.removals.length>64||
    cleared.some(c=>!c.cause||c.samples==null||c.ms==null)||total&&cleared.reduce((n,c)=>n+c.samples,0)!==total.cleared)
  gaps.push('清除明细不完整')
 const only=list.length===1&&!raw.anonymousEvents?list[0]:null
 const response=only?(only.cancelled?'CANCELLED':only.ended?'ENDED':'UNSEEN'):
  list.length>1?'MULTIPLE':raw.anonymousEvents?'PARTIAL':raw.replies?.length===0?'UNSEEN':'UNKNOWN'
 return {version:1,transport:raw.transport,sourceRate:24000,rate:16000,frameSamples:320,startMs:0,endMs,cause,
  response,responseMs:only?.cancelled?only.cancelMs:only?.endMs??null,anonymousEndMs:moment(raw.anonymousEndMs,until),
  sourceSamples,packets,rejectedSamples,invalidPackets,filteredPackets,padding,total,replies:list,
  unassigned:balance(raw.unassigned),removals:cleared,omittedRemovals,gaps:[...new Set(gaps)]}
}

export const responseNames={ENDED:'已收到结束事件',OBSERVED:'留有结束事件',UNSEEN:'未观察到结束事件',
 CANCELLED:'已取消',MULTIPLE:'多代回答',PARTIAL:'回答归属不全',UNKNOWN:'结束状态未知'}
export const duration=n=>n==null?'未知':(n/16).toLocaleString('zh-CN',{maximumFractionDigits:4})+' ms'
export const time=n=>n==null?'未知':n.toLocaleString('zh-CN')+' ms'
export function replyText(e){
 if(e.response!=='MULTIPLE')return responseNames[e.response]+(e.responseMs==null?'':' · '+time(e.responseMs))
 const ended=e.replies.filter(r=>r.ended&&!r.cancelled).length
 const cancelled=e.replies.filter(r=>r.cancelled).length
 const remaining=e.replies.length-ended-cancelled
 return e.replies.length+' 代 · '+ended+' 结束'+(cancelled?' · '+cancelled+' 取消':'')+(remaining?' · '+remaining+' 未见结束':'')
}
export const causeText=e=>causes[e.cause]||'采集原因未知'
