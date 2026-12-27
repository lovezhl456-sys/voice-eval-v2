export const key=r=>r.source.pin.key
export const active=r=>['QUEUED','RUNNING'].includes(r.task?.state)
export const approved=r=>r.versions.length>0
export const answerPending=r=>r.source.reply&&!approved(r)
export const risk=r=>r.source.coverage.hints.some(h=>h.region!=='OUTSIDE')
// 只标记证据缺口。首尾均有引用也不表示模型理解正确。
export function gaps(r){
 if(approved(r))return []
 const {source:s,task:t}=r,suggestion=t?.suggestion,why=[]
 if(s.blocked)return [s.blocked]
 if(!suggestion)return t&&['UNKNOWN','INVALID','GUARDED','STALE','BUSY','BUDGET'].includes(t.state)?['未取得可用模型草稿']:[]
 if(suggestion.draft.gap)why.push(suggestion.draft.gap)
 if(suggestion.missing.some(k=>s.reply||k!=='key'))why.push('有必填项或原文引用待补')
 if(s.reply&&s.preview.action==='WAIT'){
  const boundary=s.request.fromMs+s.preview.endMs
  const anchors=Object.values(suggestion.anchors).flat()
  const tail=s.passages.filter(p=>p.startMs>=boundary-120&&p.index!==s.pin.index)
  if(!tail.length)why.push('续说部分缺少完整文字')
  else if(!anchors.some(h=>tail.some(p=>p.index===h.index)))why.push('未引用续说部分，请核实是否漏掉补充条件')
 }
 return why
}
export const fresh=r=>!approved(r)&&!r.source.blocked&&!active(r)&&r.task?.state!=='DONE'
export const caption=r=>r.source.preview.action==='WAIT'&&r.source.reply?'等完再接话':
 ({REPLY:'直接接话',WAIT:'继续听',STOP:'停止播报',CONTINUE:'继续播报'})[r.source.preview.action]
export const labels={BUSY:'并发已满，未发送',BUDGET:'额度检查未通过',QUEUED:'排队中',RUNNING:'生成中',GUARDED:'需人工核对',STALE:'来源已变',UNKNOWN:'回执未知',INVALID:'草稿格式异常',CANCELED:'未发送',DONE:'待人工核准'}
export const seconds=t=>(t/1000).toFixed(3)+' s'
export const dollars=n=>n==null?'费用待核':'$'+(n/1e9).toFixed(6)
export const status=r=>approved(r)?'已核准 v'+r.versions[0].revision:r.source.blocked?'缺选区文字':labels[r.task?.state]||'未起草'

export const missingKey=r=>answerPending(r)&&!!r.task?.suggestion&&r.task.suggestion.missing.includes('key')
export const urgent=r=>!approved(r)&&(risk(r)||gaps(r).length>0)
export const normal=r=>!approved(r)&&!!r.task?.suggestion&&!urgent(r)
export const extraGroups={
 urgent:['优先复听',urgent],
 replies:['实答优先复听',r=>r.source.reply&&urgent(r)],
 missingKey:['关键要点待补',missingKey],
 normal:['常规复核',normal]
}
export const rank=r=>approved(r)?9:missingKey(r)?0:
 urgent(r)?(r.source.reply?1:4)+(gaps(r).length?(risk(r)?0:1):2):r.source.reply?7:8

// 先按选区去重，再计算交集。缺字段、语义疑点和原录音风险均不能直接推断实答对错。
export function summarize(rows){
 const subset=rows.filter(r=>!approved(r))
 const cases=subset.filter(urgent)
 const source=subset.filter(risk).length,gap=subset.filter(r=>gaps(r).length).length
 return {total:rows.length,waiting:subset.length,approved:rows.length-subset.length,source,gap,
  drafted:rows.filter(r=>!!r.task?.suggestion).length,missingKey:rows.filter(missingKey).length,
  overlap:source+gap-cases.length,urgent:cases.length,normal:rows.filter(normal).length,
  audioMs:cases.reduce((n,r)=>n+r.source.request.toMs-r.source.request.fromMs,0)}
}
