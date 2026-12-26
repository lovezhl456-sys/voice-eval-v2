import {api,outcomes,statuses} from '../../ui.js'
import {same} from '../../shared/text-diff.js'
import {continuation,recheckSignal,reviewEnd,grounded} from '../continuation.js'
import {preparation,frameEvidence} from './performance.js'
import {generic,missedDetail,withdrawal,opinions,quality,qualityName,changes,compareCode,joint,jointLabel,timely,timingPending,checkTask,contentLoss} from './quality.js'
export {opinions}

export const recognizer=t=>t?.model==='sense'?'SenseVoice':'Qwen3-ASR'
export const altStatus=v=>v.other?.result?.advice?.status||''

export const route=(job,slot='B',run='')=>'labels/answers/'+job+'~'+slot+(run?'~'+run:'')
export const categories={DIRECT:'回应了问题',CLARIFY:'追问或说明限制',GENERAL:'泛答或应和',OFF_TOPIC:'疑似跑题',UNKNOWN:'暂不能判断',PARTIAL:'疑似漏条件'}
export const channels={BOTH:'声音和文字都有',AUDIO_ONLY:'有声无文字',TEXT_ONLY:'有文字未检出声音',NO_AUDIO:'未检出声音',UNAVAILABLE:'证据不足'}
export const running=t=>['QUEUED','RUNNING'].includes(t?.state)
export const resumable=t=>['INTERRUPTED','FAILED','PAUSED'].includes(t?.state)
export const correctTime=timely
export const machine=v=>v.complete?.result?.advice?.status||''
export const comparable=v=>!!(machine(v)&&v.human&&!['NO_AUDIO','CHECK_TASK'].includes(v.human.decision))
export const disagreed=v=>comparable(v)&&compareCode(v.human.decision)!==machine(v)
export const risk=v=>v.scan.required&&v.scan.evidence&&correctTime(v)&&(
 v.conflict||missedDetail(v)||generic(v)||quality(v)==='miss'||['OFF_TOPIC','UNKNOWN'].includes(machine(v))||['NO_AUDIO','TEXT_ONLY'].includes(v.scan.channel))
// 只要一侧需要复查，同一题次的另一侧也进入候选范围。后续仍与用户选的版本、关键词取交集。
function needsCheck(v){
 if(!v.scan.required)return false
 if(!v.scan.evidence||!correctTime(v)||v.scan.cut)return true
 if(v.human)return quality(v)!=='ok'
 return !v.sameJudge||risk(v)
}
const reviewPair=v=>v.scan.required&&v.pair.versions.some(needsCheck)
// 最大偏差不等于起声时的偏差，只用于提示临界复测。不从原始接话时延中扣减。
export function timingBorder(v){
 const {lagMs,firstMs}=v.take.result||{}
 return v.scan.required&&lagMs>0&&firstMs!=null&&Math.min(Math.abs(firstMs),Math.abs(firstMs-3000))<=lagMs
}
export const afterWindow=v=>v.scan.extended&&v.take.result?.verdict==='SILENT'&&v.scan.assistant?.firstMs!=null&&
 v.scan.assistant.firstMs>=(Math.ceil((v.scan.clipMs+5500)/20)+1)*20
export const candidate=v=>!!v.scan.evidence&&v.scan.required&&!v.scan.extended
export const disagreement=v=>['AUDIO_ONLY','TEXT_ONLY'].includes(v.scan.channel)
// 清单中的附和、打断和只等续说也可听原三轨，不把旧播报当成回答，不开启内容核对。
export const listenOnly=(v,archive)=>!!(archive&&v&&!v.scan.required&&['WAIT','STOP','CONTINUE'].includes(v.scan.action)&&
 v.take.status==='DONE'&&v.take.mixed&&v.take.caller&&v.take.assistant)
export const outcome=v=>outcomes[v.take.result?.verdict]||'未完成'
export function summary(v){
 if(!v.scan.required)return '无需回答'
 if(!v.scan.evidence)return '证据不足'
 if(v.human)return '人工 · '+opinions[v.human.decision]
 if(running(v.task)||resumable(v.task))return statuses[v.task.state]
 if(v.conflict)return '初筛有分歧'
 if(!v.scan.ready)return ['TEXT_ONLY','NO_AUDIO'].includes(v.scan.channel)?'未听到持续声音':'待复听'
 return categories[machine(v)]||(v.complete?'已转写':'待核对')
}
export function color(v){
 if(!v.scan.required)return ''
 if(v.human)return quality(v)==='miss'?'red':quality(v)==='pending'?'amber':'blue'
 if(running(v.task))return 'blue'
 if(v.conflict)return 'amber'
 if(v.task?.state==='FAILED'||machine(v)==='OFF_TOPIC'||['NO_AUDIO','TEXT_ONLY'].includes(v.scan.channel))return 'red'
 if(!v.scan.ready||v.scan.cut||['GENERAL','PARTIAL','UNKNOWN'].includes(machine(v)))return 'amber'
 return ''
}
export function priority(v){
 if(!v.scan.required)return -5
 if(regressed(v))return 17
 if(contentLoss(v))return 16
 if(!v.human&&withdrawal(v))return 15
 if(!v.human&&missedDetail(v))return 14
 if(!v.human&&correctTime(v)&&generic(v))return 13
 if(!v.human&&v.scan.assistant?.maxGapMs>=1000)return 12
 if(v.human)return -1
 if(v.task?.state==='FAILED')return 11
 if(machine(v)==='OFF_TOPIC')return correctTime(v)?10:8
 if(v.conflict)return correctTime(v)?9:7
 if(v.scan.channel==='TEXT_ONLY')return 9
 if(!v.scan.ready)return 7
 if(risk(v))return 6
 if(v.scan.cut)return 5
 if(v.scan.channel==='AUDIO_ONLY')return 4
 return !v.task?3:1
}
export const regressed=v=>v.side!=='A'&&(v.pair.change==='REGRESSED'||changes(v)==='lost'||contentLoss(v)==='confirmed')
export const tabs=[
 ['required','要求回答',v=>v.scan.required],['risk','按时仍有疑点',risk],
 ['topic','疑似跑题',v=>machine(v)==='OFF_TOPIC'],['cut','末尾有风险',v=>v.scan.cut],
 ['diff','声音或文字缺一',disagreement],['human','已人工复核',v=>!!v.human]
]
export const scopes=[
 ['all','全部通话',()=>true],['conflict','两路分类有分歧',v=>v.conflict],
 ['reviewPair','疑点题 · 同题对听',reviewPair],
 ['spotCheck','抽查其余应答题',v=>v.scan.required&&!reviewPair(v)],
 ['regressed','新增退步 · 原判、回答或综合',regressed],
 ['contentLoss','内容退步线索 · 待复听',v=>contentLoss(v)==='suggested'],
 ['timelyGeneric','按时但泛答',v=>correctTime(v)&&generic(v)],
 ['earlyPause','停顿内抢答',v=>continuation(v.take.result)?.stage==='pause'],
 ['earlySpeech','续说时抢答',v=>continuation(v.take.result)?.stage==='speech'],
 ['reviewEnd','句末后仍有声 · 待核',v=>reviewEnd(v.take.result)!=null],
 ['grounded','已复核整句 · 对象和条件',v=>grounded(v.take.result)],
 ['waitContinued','检测到续说并继续听',v=>!!continuation(v.take.result)?.continued],
 ['waitReported','续说 · 有整句复核记录',v=>recheckSignal(v.take.result)==='reported'],
 ['waitUnreported','续说 · 未见整句复核记录',v=>recheckSignal(v.take.result)==='unreported'],
 ['withdrawnSilent','已撤回但未接话',withdrawal],
 ['joint','按时且已确认有效',joint],['contentPending','内容仍待核',v=>quality(v)==='pending'],
 ['timingPending','时序待核或缺结果',timingPending],
 ['checkTask','原题是否要求实答',checkTask],
 ['contentFail','确认无效或无声',v=>quality(v)==='miss'],
 ['partial','疑似漏答或漏条件',missedDetail],['generic','泛答或仅应声',generic],
 ['combinedLost','按时且有效 · 新增退步',v=>changes(v)==='lost'],
 ['combinedFixed','按时且有效 · 已修复',v=>changes(v)==='fixed'],
 ['waitFallback','短段识别超时或不可用',v=>v.take.result?.events?.some(e=>e.type==='realtime.gate.fallback')],
 ['format','忽略格式后文字一致，分类不同',v=>v.conflict&&!v.different],
 ['alternate','已有两路转写',v=>!!v.other],['textdiff','两路转写有差异',v=>v.different],
 ['bothTopic','均提示疑似跑题',v=>v.sameJudge&&machine(v)==='OFF_TOPIC'&&altStatus(v)==='OFF_TOPIC'],['ready','可在本机核对',v=>v.scan.ready],
 ['lateAudio','观察窗结束后才有声',afterWindow],
 ['longGap','回答中途空白 ≥ 1 秒',v=>v.scan.assistant?.maxGapMs>=1000],
 ['slowFrame','报告单帧耗时 ≥ 1 秒',v=>frameEvidence(v).frame>=1000],
 ['waitRelease','有上通释放等待记录',v=>frameEvidence(v).idle!=null],
 ['rechecked','本通执行了静音自检',v=>v.take.result?.events?.some(e=>e.type==='realtime.preload')],
 ['recentProbe','沿用近期静音自检',v=>v.take.result?.events?.some(e=>e.type==='realtime.probe.reused')],
 ['timingBorder','接话临界 · 关注调度偏差',timingBorder],
 ['pending','待启动',v=>v.scan.ready&&!v.task],['active','排队或处理中',v=>v.tasks.some(running)],
 ['paused','暂停或需重试',v=>v.tasks.some(resumable)],['silent','未检出持续声音',v=>['NO_AUDIO','TEXT_ONLY'].includes(v.scan.channel)],
 ['unheard','要求回答 · 待人工复核',v=>v.scan.required&&!!v.scan.evidence&&!v.human],
 ['missing','缺少双轨证据',v=>v.scan.required&&!v.scan.evidence],
 ['disagreed','人工与当前主表初筛不同',disagreed],
 ['byEar','人工意见未引用机器记录',v=>v.human&&!v.human.task],
 ['other','无需回答',v=>!v.scan.required],
 ...Object.entries(categories).map(([key,name])=>[key,'初筛 · '+name,v=>machine(v)===key])
]
export function group(job,slot,checks){
 const known=new Map(checks.map(x=>[x.id,x]))
 return job.rows.map((row,n)=>{
  const pair={n:n+1,sample:row.sample,round:row.round,title:row.title,group:row.group||'',change:row.change,versions:[]}
  for(const [take,side] of [[row.a,'A'],[row.b,slot]]){
   if(!take)continue
   const scan=known.get(take.id)
   if(!scan||scan.sample&&scan.sample!==pair.sample)throw new Error('当前证据与题次不一致，请刷新')
   pair.versions.push({id:take.id,pair,side,take,scan,counterpart:take.counterpart,name:job.names[take.target]||side,tasks:[],reviews:[]})
  }
  return pair
 }).filter(p=>p.versions.length)
}
const index=(items,prop)=>{
 const map=new Map()
 for(const row of items){
  if(!map.has(row[prop]))map.set(row[prop],[])
  map.get(row[prop]).push(row)
 }
 return map
}
export function classify(v,tasks){
 // 固定显示顺序，后台完成时间和重开页面不会反转两个识别器。内容版本不同则保留分列，不合并。
 const complete=tasks.filter(t=>t.state==='DONE'&&t.result)
 const one=model=>complete.find(t=>(t.model||'qwen')===model&&t.result.advice)||complete.find(t=>(t.model||'qwen')===model)
 const qwen=one('qwen'),sense=one('sense')
 v.complete=(qwen?.result.advice||!sense?.result.advice)?(qwen||sense):sense
 v.other=qwen&&sense?(v.complete===qwen?sense:qwen):null
 v.sameJudge=!!(machine(v)&&altStatus(v)&&v.complete.judge&&v.complete.judge===v.other.judge)
 v.conflict=v.sameJudge&&machine(v)!==altStatus(v)
}
export function merge(calls,data){
 const tasks=index(data.tasks,'run'),reviews=index(data.reviews||[],'id')
 for(const v of calls){
  const saved=tasks.get(v.id)||[]
  v.tasks=saved.filter(t=>v.scan.evidence&&t.evidence===v.scan.evidence)
  v.task=v.tasks[0]
  classify(v,v.tasks)
  v.text=v.complete?.result||v.task?.result
  v.different=!!v.other&&['customer','assistant'].some(k=>!same(v.text[k].text,v.other.result[k].text))
  v.reviews=reviews.get(v.id)||[]
  v.human=v.reviews.find(r=>r.evidence===v.scan.evidence)
  v.stale=v.tasks.length!==saved.length||v.human!==v.reviews[0]
 }
}
export const unique=calls=>[...new Map(calls.map(x=>[x.id,x])).values()]
export async function parts(items,size,load,alive){
 const result=[]
 for(let i=0;i<items.length&&alive();i+=size){
  const part=await load(items.slice(i,i+size),i)
  if(!alive())break
  result.push(part)
 }
 return result
}
export async function refresh(calls,alive){
 const ids=unique(calls).map(v=>v.id)
 const data=await parts(ids,120,p=>api('answers/status',p),alive)
 if(alive())merge(calls,{tasks:data.flatMap(d=>d.tasks),reviews:data.flatMap(d=>d.reviews)})
}
export async function pulse(calls,alive){
 const pending=new Map()
 for(const v of unique(calls))for(const t of v.tasks)if(running(t))pending.set(t.id,t)
 const updates=await parts([...pending.keys()],120,p=>api('answers/pulse',p),alive)
 if(!alive())return
 const changed=new Set(),all=updates.flat()
 if(all.length!==pending.size)throw new Error('任务清单已变化，请刷新后继续')
 let dirty=false
 for(const newest of all){
  const t=pending.get(newest.id)
  if(!t||t.run!==newest.run)throw new Error('任务与原通话不匹配')
  if(!running(newest)||newest.hasText!==!!t.result||t.version!==newest.version)changed.add(t.run)
  else if(t.state!==newest.state||t.notice!==newest.notice){
   Object.assign(t,{state:newest.state,notice:newest.notice})
   dirty=true
  }
 }
 if(changed.size)await refresh(calls.filter(v=>changed.has(v.id)),alive)
 return dirty||!!changed.size
}
export const firstTask=t=>t?statuses[t.state]||t.state:'未启动'
export function exportRows(calls){
 // 脱敏表只输出位置、计数与结构化分类，不带录音标识、姓名、题名或任何原文。
 return [['题次','遍次','版本','原判','接话ms','调度最大偏差ms','临界复查','是否需答','声音与系统文字','助手起声ms','助手声音ms','距末尾ms','末尾风险',
  '处理状态','转写器','转写版本','内容核对版本','机器初筛','机器依据代码','对照转写器','对照转写版本','对照判断版本','对照初筛','转写差异','同版初筛分歧','人工版本','人工意见','人工意见引用机器记录','人工与主表初筛分歧',
  '设置到就绪ms','静音自检','助手最长内部空白ms','空白起点ms','起声后首秒有声ms','回答质量','按时且有效','漏条件线索','泛答线索','内容退步','上通释放等待ms','报告最慢单帧ms'],
 ...calls.map(v=>[v.pair.n,v.pair.round,v.side,outcome(v),v.take.result?.firstMs,v.take.result?.lagMs,timingBorder(v)?'是':'',v.scan.required?'是':'否',
  v.scan.required?channels[v.scan.channel]:'',v.scan.assistant?.firstMs,v.scan.assistant?.activeMs,v.scan.assistant?.tailMs,
  v.scan.assistant?.firstMs!=null?v.scan.cut?'是':'否':'',v.task?firstTask(v.task):'',v.complete?recognizer(v.complete):'',v.complete?.asr?.slice(0,12),
  v.complete?.judge?.slice(0,12),categories[machine(v)],v.complete?.result?.advice?.code,
  v.other?recognizer(v.other):'',v.other?.asr?.slice(0,12),v.other?.judge?.slice(0,12),categories[altStatus(v)],
  v.other?v.different?'是':'否':'',v.sameJudge?v.conflict?'是':'否':'',v.human?.version,opinions[v.human?.decision],
  v.human?v.human.task?'是':'否':'',comparable(v)?disagreed(v)?'是':'否':'',preparation(v).ms,preparation(v).probe,
  v.scan.assistant?.maxGapMs,v.scan.assistant?.gapAtMs,v.scan.assistant?.firstSecondActiveMs,qualityName(v),
  jointLabel(v),missedDetail(v)?'是':'',generic(v)?'是':'',
  ({confirmed:'已确认',suggested:'初筛待核'})[contentLoss(v)]||'',frameEvidence(v).idle,frameEvidence(v).frame])]
}
