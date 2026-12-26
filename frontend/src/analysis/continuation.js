// 只定位已经保存的等待与续说事件。缺少证据时不从转写、评分或回答首包猜测实际起声。
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=3_600_000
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

// 事件上报存在数量上限。没看到整句记录时，只提示复听，不能推断模型没有听到后半句。
export function recheckSignal(result){
 const p=continuation(result)
 if(!p?.continued)return ''
 return p.reheard?'reported':'unreported'
}

export function waitSummary(result){
 const p=continuation(result)
 if(!p)return ''
 const label=p.stage==='pause'?'停顿内抢答':p.stage==='speech'?'续说时重叠':
  p.reheard?'已核对整句':p.expired?'等待到期':p.continued?'已等到续说':'续说检查'
 return label+' · 同时有声 '+p.joint+' ms'
}
