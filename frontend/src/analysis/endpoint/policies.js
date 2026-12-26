// 原通话按题次展示。模拟只评一次相同音频、同一检测起点，不把版本数和遍数当成新证据。
export const key=w=>w.sample+'~'+w.kind
export function normalize(records){
 const origins=new Map()
 for(const row of records){
  const id=row.clip+'/'+row.originMs
  if(!origins.has(id))origins.set(id,[])
  origins.get(id).push(row)
 }
 const windows=[],conflicts=new Set()
 for(const group of origins.values()){
  if(group.some(w=>w.kind!==group[0].kind||w.durationMs!==group[0].durationMs)){
   group.forEach(w=>conflicts.add(key(w)));continue
  }
  const common=(k,fallback)=>group.every(w=>w[k]===group[0][k])?group[0][k]:fallback
  windows.push({...group[0],samples:[...new Set(group.map(w=>w.sample))],
   source:common('source','unknown'),lang:common('lang','')})
 }
 return {windows,conflicts:conflicts.size}
}

function readScores(frames,step){
 let heardUntil=0
 return frames.map((frame,i)=>{
  if(!Array.isArray(frame)||frame.length!==3)throw Error('每帧须有判定时间、已听时间和句末概率。')
  const [at,heard,probability]=frame
  const ordered=at===(i+1)*step&&Number.isSafeInteger(heard)&&heard>=heardUntil&&heard<=at
  if(!ordered||!Number.isFinite(probability)||probability<0||probability>1){
   throw Error('分数文件包含跳帧、时间倒退、未来音频或无效概率。')
  }
  heardUntil=heard
  return probability
 })
}

export function validate(pack,job,windows){
 if(pack?.version!==1||pack.job!==job||pack.causal!==true||!Array.isArray(pack.rows)||
    typeof pack.detector!=='string'||!pack.detector.trim()||pack.detector.length>128||
    ![10,20,25,50,100].includes(pack.stepMs))throw Error('请核对文件版本、批次、检测器、帧步长和因果声明。')
 const index=new Map(windows.flatMap(w=>w.samples.map(sample=>[key({sample,kind:w.kind}),w])))
 const series=new Map(),seen=new Set(),step=pack.stepMs
 let ceiling=3000
 for(const row of pack.rows){
  if(typeof row?.sample!=='string'||!['pause','end'].includes(row.kind))throw Error('分数文件包含无效的用例或窗口类型。')
  const w=index.get(key(row))
  if(!w||row.originMs!==w.originMs||seen.has(key(row))||!Array.isArray(row.frames))
   throw Error('检测窗口与冻结起点不符，或有重复记录。')
  seen.add(key(row))
  const scores=readScores(row.frames,step)
  const length=row.frames.length*step
  // 已覆盖到续说前最后一帧的停顿，无须再等待下一帧来证明没有触发。
  const fullPause=w.kind==='pause'&&length+step>=w.durationMs
  if(!fullPause)ceiling=Math.min(ceiling,length)
  const old=series.get(key(w))
  if(old&&(old.length!==scores.length||old.some((v,i)=>v!==scores[i])))throw Error('同音频同起点出现相互矛盾的分数。')
  series.set(key(w),scores)
 }
 if(!windows.length||series.size!==windows.length||ceiling<100)throw Error('缺少冻结窗口或共同观测时间不足 100 ms，未启用分数模拟。')
 return {detector:pack.detector,step,series,ceiling}
}

// 第一帧的时刻为一个步长，数组下标从 0 开始。
const firstFrame=(minimumMs,stepMs)=>Math.max(0,Math.ceil(minimumMs/stepMs)-1)

// 只读当前已到达的分数。恰逢续说时用户优先；恰逢超时时有分数命中则记为命中。
export function outcome(w,policy,scores){
 const stop=w.kind==='pause'?w.durationMs:Infinity
 const {min,threshold,timeout}=policy
 let at=timeout,trigger='timeout'
 if(scores){
  const frames=scores.series.get(key(w))
  for(let i=firstFrame(min,scores.step);i<frames.length;i++){
   const time=(i+1)*scores.step
   if(time>timeout||time>=stop)break
   if(frames[i]>=threshold){at=time;trigger='score';break}
  }
 }
 if(at>=stop)return {at:null,trigger:'continue',cut:false}
 return {at,trigger,cut:w.kind==='pause'}
}

export function evaluate(windows,policy,scores){
 let cuts=0,pauses=0,ends=0,delay=0,timeouts=0,forced=0
 for(const w of windows){
  const hit=outcome(w,policy,scores)
  if(w.kind==='pause'){
   pauses++
   if(hit.cut)cuts++
   if(hit.trigger==='timeout')forced++
  }else{
   ends++;delay+=hit.at
   if(hit.trigger==='timeout')timeouts++
  }
 }
 return {...policy,cuts,pauses,ends,forced,timeouts,wait:ends?delay/ends:null,rate:pauses?100*cuts/pauses:null}
}

const thresholds=[.1,.2,.3,.4,.5,.6,.7,.8,.9,.95,.99]
const limits=[100,150,200,250,300,350,400,450,500,550,600,700,800,900,1000,1200,1500,1800,2000,2200,2500,3000]
const silences=[0,100,200,300,400,500,600,800,1000,1200,1500,1800,2000]

// 相同起点和最短静音下，所有超时策略共用各阈值首次命中的毫秒。
// 阈值从低到高排列，一次遍历就能依次确定命中点。0 表示尚未命中。
function crossings(window,scores,minimums){
 const times=new Uint16Array(minimums.length*thresholds.length)
 const frames=scores.series.get(key(window))
 const resumeMs=window.kind==='pause'?window.durationMs:Infinity
 for(let row=0;row<minimums.length;row++){
  const offset=row*thresholds.length
  const first=firstFrame(minimums[row],scores.step)
  let nextThreshold=0
  for(let i=first;i<frames.length&&nextThreshold<thresholds.length;i++){
   const at=(i+1)*scores.step
   if(at>=resumeMs||at>scores.ceiling)break
   while(nextThreshold<thresholds.length&&frames[i]>=thresholds[nextThreshold]){
    times[offset+nextThreshold]=at
    nextThreshold++
   }
  }
 }
 return {times,resumeMs}
}

// 句末没有触发时按超时计等候。句中只要先等到续说就不会误截。
function scorePoint(series,index,pauses,min,threshold,timeout){
 const ends=series.length-pauses
 let cuts=0,forced=0,timeouts=0,delay=0
 for(const {times,resumeMs} of series){
  const at=times[index]
  const hit=at!==0&&at<=timeout
  if(resumeMs===Infinity){
   delay+=hit?at:timeout
   if(!hit)timeouts++
  }else if(hit){
   cuts++
  }else if(timeout<resumeMs){
   cuts++
   forced++
  }
 }
 return {min,threshold,timeout,cuts,pauses,ends,forced,timeouts,
  wait:ends?delay/ends:null,rate:pauses?100*cuts/pauses:null}
}

export function grid(windows,scores){
 if(!scores)return limits.map(timeout=>evaluate(windows,{timeout},null))
 const points=[]
 const minimums=silences.filter(ms=>ms<scores.ceiling)
 const series=windows.map(w=>crossings(w,scores,minimums))
 const pauses=windows.filter(w=>w.kind==='pause').length
 // 命中表按最短静音、阈值排列，每个超时上限从表首读取可用的组合。
 for(const timeout of limits){
  if(timeout>scores.ceiling)break
  let index=0
  for(const min of minimums){
   if(min>=timeout)break
   for(const threshold of thresholds){
    points.push(scorePoint(series,index,pauses,min,threshold,timeout))
    index++
   }
  }
 }
 return points
}

function byWait(a,b){
 return a.wait-b.wait||a.rate-b.rate||a.timeouts-b.timeouts||a.forced-b.forced||a.timeout-b.timeout
}

function byCutRate(a,b){
 return a.rate-b.rate||byWait(a,b)
}

export function best(points,dimension,budget){
 if(!Number.isFinite(budget)||budget<0||!['wait','rate'].includes(dimension))return null
 // 给定等待上限先压低误截率，给定误截上限先减少等待。同分再按超时次数和时长决胜。
 const compare=dimension==='wait'?byCutRate:byWait
 let choice=null
 for(const point of points){
  if(point.rate==null||point.wait==null||point[dimension]>budget)continue
  if(!choice||compare(point,choice)<0)choice=point
 }
 return choice
}

// 按等待从短到长扫描，只保留误截率严格下降的点。
export function front(points){
 const list=points.filter(p=>p.wait!=null&&p.rate!=null).sort(byWait)
 let lowestRate=Infinity
 return list.filter(point=>{
  if(point.rate>=lowestRate)return false
  lowestRate=point.rate
  return true
 })
}
