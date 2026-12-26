import {quality,timely,contentLoss,generic,missedDetail,changes,checkTask,withdrawal} from './quality.js'
import {continuation} from '../continuation.js'

// 这里只分配复听顺序，原版时序和人工结论不受影响。同一题次的另一版只用于对照。
const initial=v=>v.complete?.result?.advice?.status
const candidate=v=>v.side!=='A'&&v.pair.change==='REGRESSED'
function risk(v){
 if(!v.scan.required)return false
 if(candidate(v)||changes(v)==='lost'||contentLoss(v)||withdrawal(v))return true
 if(!v.scan.evidence||!timely(v)||v.scan.cut||v.scan.assistant?.maxGapMs>=1000)return true
 if(v.human)return quality(v)!=='ok'
 return v.conflict||generic(v)||missedDetail(v)||quality(v)==='miss'||
  ['UNKNOWN','OFF_TOPIC'].includes(initial(v))||['TEXT_ONLY','NO_AUDIO'].includes(v.scan.channel)
}
function disputed(v){
 return v.scan.required&&(!v.scan.evidence||v.stale||v.conflict||checkTask(v)||v.human?.decision==='UNKNOWN'||
  !!(initial(v)&&v.human&&({COMPLETE:'DIRECT',NECESSARY:'CLARIFY'}[v.human.decision]||v.human.decision)!==initial(v)))
}
function fixes(v){
 return v.scan.required&&(v.pair.change==='FIXED'||candidate(v)||!!changes(v)||!!contentLoss(v)||
  quality(v)==='miss'||['EARLY','LATE','SILENT','WRONG','MISSED'].includes(v.take.result?.verdict))
}
export const queues=[
 ['riskQueue','先听风险题',v=>v.scan.required&&v.pair.versions.some(risk),'按题次成对查看时序异常、内容疑点、撤回、长空白或证据不足。'],
 ['restQueue','核对剩余题',v=>v.scan.required&&!v.pair.versions.some(risk),'其余应答题，含尚无初筛、初筛未见风险及已复核项。未复核不代表通过。'],
 ['disputeQueue','解决分歧',v=>v.scan.required&&v.pair.versions.some(disputed),'初筛不一致、人工与初筛不同、题意待核或证据不足。复核意见不能替代正式裁决。'],
 ['fixQueue','验证修复',v=>v.scan.required&&v.pair.versions.some(fixes),'本批的修复、退步和已知问题。复测仅生成选题草稿，跨批稳定性请到版本趋势核对。']
]
const groups={
 '工作队列':'riskQueue restQueue disputeQueue fixQueue reviewPair spotCheck',
 '范围与处理':'all required other pending ready active paused human unheard byEar',
 '时序与续说':'earlyPause earlySpeech waitContinued waitReported waitUnreported withdrawnSilent waitFallback timingBorder',
 '回答与变化':'risk topic regressed contentLoss timelyGeneric joint contentPending checkTask contentFail partial generic combinedLost combinedFixed',
 '录音与性能':'cut diff lateAudio longGap slowFrame waitRelease rechecked recentProbe silent missing',
 '转写与分歧':'conflict format alternate textdiff bothTopic disagreed'
}
export function filterCategories(entries,search=''){
 const q=search.trim().toLowerCase(),out=new Map()
 for(const row of entries){
  const [id,label]=row
  const group=Object.keys(groups).find(k=>groups[k].split(' ').includes(id))||'初筛类别'
  if(![group,label,id].some(x=>x.toLowerCase().includes(q)))continue
  if(!out.has(group))out.set(group,[])
  out.get(group).push(row)
 }
 return out
}

// 仅在同一标注和相同选区、声音证据有效、双方检测到同一句末时采用相对听点。
export function endAnchor(v){
 const s=v?.scan
 if(!s?.evidence||!s.required||!s.source||!s.customer||s.source.toMs-s.source.fromMs!==s.clipMs)return null
 const end=s.action==='WAIT'?continuation(v.take.result)?.end:s.action==='REPLY'?s.customer.lastMs:null
 return Number.isFinite(end)&&end>0&&end<=s.clipMs&&end<s.durationMs?end:null
}
export function alignedPoint(from,to,ms){
 const x=endAnchor(from),y=endAnchor(to)
 if(x==null||y==null||!Number.isFinite(ms)||from.pair!==to.pair||!from.scan.sample||
   from.scan.sample!==to.scan.sample||from.scan.action!==to.scan.action||from.scan.clipMs!==to.scan.clipMs)return null
 if(!['id','version','index','fromMs','toMs'].every(k=>from.scan.source[k]!=null&&from.scan.source[k]===to.scan.source[k]))return null
 const point=ms-x+y
 return point>=0&&point<to.scan.durationMs?point:null
}

export function eventCues(v){
 const length=v.scan.durationMs
 const cues=[]
 const put=(label,at,source,text='')=>{
  if(Number.isSafeInteger(at)&&at>=0&&at<length)cues.push({label,at,source,text})
 }
 const resume=continuation(v.take.result)
 if(resume){
  put('停顿开始',resume.start,'已确认标注')
  put('客户续说',resume.until,'已确认标注')
  put('续说结束',resume.end,'时序复核')
 }
 const labels={'realtime.gate.wait':'等待放行','realtime.gate.hold':'继续听','realtime.gate.open':'开口许可',
  'realtime.gate.revoked':'撤回待播','realtime.gate.withdrawn':'撤回旧稿','realtime.gate.continued':'检测到续说',
  'realtime.gate.reheard':'整句复核','realtime.responding':'开始生成','realtime.chunk':'首包抵达',
  'play.clear':'取消播放','label.early':'抢答判定','output.first':'首个有效声'}
 for(const e of v.take.result?.events||[])if(Object.hasOwn(labels,e.type))put(labels[e.type],e.ms,e.type,e.text)
 put('助手实播起声',v.scan.assistant?.firstMs,'助手轨 · 持续有声帧')
 if(v.scan.assistant?.maxGapMs>=1000)put('中途空白',v.scan.assistant.gapAtMs,'助手轨 · 持续声间隔',v.scan.assistant.maxGapMs+' ms')
 if(v.scan.cut)put('尾部风险',v.scan.assistant?.lastMs-20,'助手轨 · 末段有声帧')
 return cues.sort((a,b)=>a.at-b.at)
}

// 只从当前范围的未听项中抽取，优先覆盖不同话轮类型和来源。同一题次的候选版本一起保留。
export function auditSample(items,limit=5,random=Math.random){
 const groups=new Map(),seen=new Set()
 for(const item of items){
  if(!item.scan.evidence||!item.scan.required||item.human||seen.has(item.pair))continue
  const key=JSON.stringify([item.scan.action,item.pair.group||''])
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(item.pair)
  seen.add(item.pair)
 }
 const picked=new Set()
 const bins=[...groups.values()]
 while(picked.size<limit&&bins.length){
  const first=Math.floor(random()*bins.length)
  bins.push(...bins.splice(0,first))
  for(const bin of [...bins]){
   picked.add(bin.splice(Math.floor(random()*bin.length),1)[0])
   if(!bin.length)bins.splice(bins.indexOf(bin),1)
   if(picked.size>=limit)break
  }
 }
 return items.filter(v=>picked.has(v.pair))
}
