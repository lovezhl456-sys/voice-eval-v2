// 只定位已经保存的等待与续说事件。缺少证据时不从转写、评分或回答首包猜测实际起声。
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=3_600_000
// 直接问答也能触发整句复核。仅证明网关上报过此动作，不能据此推断实播正确。
export function grounded(result){
 return Array.isArray(result?.events)&&result.events.some(e=>e.type==='realtime.gate.grounded'&&time(e.ms))
}
export function continuation(result){
 const events=result?.events
 if(!Array.isArray(events)||!events.length)return null
 const find=type=>events.find(e=>e.type===type)
 const start=find('label.criterion')?.ms,resumed=find('label.continuation')
 if(!time(start)||!time(resumed?.ms)||resumed.ms<=start)return null
 const until=resumed.ms
 // 旧版只将两个时长保存在这条固定格式的事件内。不能识别的格式继续展示原事件。
 const values=/^续说核对至 (\d+) ms，双方同时有声 (\d+) ms$/.exec(resumed.text)
 const end=Number(values?.[1]),joint=Number(values?.[2])
 if(!time(result.durationMs)||!time(end)||end<=until||!time(joint)||joint>end-until+20||end>result.durationMs)return null
 const focus=find('label.early')?.ms,first=find('output.first')?.ms
 const early=result.verdict==='EARLY'&&time(focus)&&focus>=start&&focus<end
 const stage=early?(focus<until?'pause':'speech'):''
 return {start,until,end,joint,stage,focus:early?focus:null,first:time(first)?first:null,
  held:!!find('realtime.gate.hold'),continued:!!find('realtime.gate.continued'),
  expired:!!find('realtime.gate.expired'),reheard:!!find('realtime.gate.reheard')}
}

// 老报告使用 label.uncertain 表达多种待核原因。只定位与续说句末一致的已知原因。
export function reviewEnd(result){
 if(result?.verdict!=='REVIEW')return null
 const p=continuation(result)
 if(!p||p.joint)return null
 const events=result.events.filter(e=>e.type==='label.uncertain')
 return events.length===1&&events[0].ms===p.end&&events[0].text==='已通过等待检查，句末之后还有客户声音，请核对选区或指定续说终点'?p.end:null
}

// 事件上报存在数量上限。没看到整句记录时，只提示复听，不能推断模型没有听到后半句。
export function recheckSignal(result){
 const p=continuation(result)
 if(!p?.continued)return ''
 return p.reheard||grounded(result)?'reported':'unreported'
}

// 固定打断题可能把旧回答中的停顿当作新一句。只展示同时满足音轨与播放记录的反例。
export function bargeReview(mode,result){
 if(mode!=='BARGE'||result?.verdict!=='EARLY'||result.turns?.length!==2||!Array.isArray(result.events))return null
 const t=result.turns[1]
 if(!t||t.turn!==2||!time(t.endMs)||!time(t.voiceMs)||t.waitMs!==t.voiceMs-t.endMs||t.waitMs>=0)return null
 const at=key=>result.events.filter(e=>e.type===key).map(e=>e.ms)
 const start=at('play.start'),stop=at('play.clear'),heard=at('output.next'),caller=at('input.next')
 if(start.length!==2||stop.length!==1||heard.length!==1||caller.length!==1||heard[0]!==t.voiceMs)return null
 const sequence=[start[0],caller[0],heard[0],stop[0],t.endMs,start[1],result.durationMs]
 if(!sequence.every((v,i)=>time(v)&&(!i||sequence[i-1]<v)))return null
 return {focus:heard[0],stop:stop[0],end:t.endMs,next:start[1]}
}

export function waitSummary(result){
 const p=continuation(result)
 if(!p)return ''
 const label=p.stage==='pause'?'停顿内抢答':p.stage==='speech'?'续说时重叠':
  p.reheard?'已核对整句':p.expired?'等待到期':p.continued?'已等到续说':'续说检查'
 return label+' · 同时有声 '+p.joint+' ms'
}
