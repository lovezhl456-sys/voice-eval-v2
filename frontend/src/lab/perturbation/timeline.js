// 时间轴只使用实际改变音频的帧。相邻命中合并成区间，长录音也可逐段定位。
export function segments(times,frameMs,durationMs){
 const result=[]
 for(const start of times){
  if(!Number.isFinite(start)||start<0||start>=durationMs)continue
  const last=result.at(-1)
  const end=Math.min(start+frameMs,durationMs)
  if(last&&start===last.end)last.end=end
  else result.push({start,end})
 }
 return result
}

export const seconds=ms=>Number.isFinite(ms)?(ms/1000).toFixed(3)+' s':'—'

export function marks(intervals,duration){
 if(!intervals.length||duration<=0)return ''
 const ratio=1000/duration
 const bands=intervals.map(({start,end})=>{
  const width=Math.max(2,(end-start)*ratio)
  return `<rect x="${start*ratio}" y="0" width="${width}" height="16"><title>${start}–${end} ms</title></rect>`
 })
 return `<svg viewBox="0 0 1000 16" preserveAspectRatio="none" aria-hidden="true">${bands.join('')}</svg>`
}
