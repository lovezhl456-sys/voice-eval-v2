import {continuation} from '../continuation.js'
import {preparation} from '../answers/performance.js'

export const stages={setup:'连接准备',input:'客户输入',vad:'判停与门控',asr:'识别',llm:'生成',tts:'合成',
 wav:'整段请求',response:'回答',playback:'下行与播放',capture:'收音',protocol:'电话',rule:'计时判据'}
export const sources={recorder:'录音侧',controller:'会话控制',http:'HTTP 请求',gateway:'网关',stream:'流式接入',downlink:'本地下行',local:'本机',legacy:'原始记录',label:'标注与评分'}
export const states={observed:'实测',reported:'上报',cancelled:'已取消',late:'迟到',failed:'失败',truncated:'已截断',legacy:'原记录'}
export const sides={direct:'工作台直连',loopback:'电话回环',sip:'主叫收包',inbound:'被叫发送',asr:'本地识别'}
const verbs={
 turn_start:'检测到发言开始',eager:'检测到候选句末',turn_end:'检测到发言结束',eot_hold:'等待判停确认',eot_release:'判停确认结束',
 resumed:'用户继续说话',continuation_wait:'句意未完，继续收音',recovered_end:'续说后重新判停',wait_for_user:'用户要求等待',tail_check:'复核句尾',near_request:'来电人要说话',
 asr_first:'首次识别',asr_stable:'转写连续一致',asr_final:'识别定稿',asr_failed:'识别失败',
 draft:'准备回答草稿',draft_reuse:'复用被确认的草稿',draft_continued:'用户续说',draft_revised:'识别修订',draft_failed:'草稿未成功',withdraw:'撤销草稿',
 commit_draft:'批准匹配的草稿',commit_final:'按定稿重新作答',llm_first:'中控收到首段文字',reply_local:'本机规则处理',
 first_clause:'首句通过检查',response_complete:'回答生成结束',response_limited:'回答到达长度上限',goal_correction:'用户改口',
 goal_cancel:'用户撤回',goal_switch:'切换话题',goal_follow_up:'继续追问',tts_request:'请求语音合成',tts_audio:'合成音频返回',
 draft_audio_hit:'复用预合成',draft_audio_miss:'预合成未命中',delegated:'Live 发出委派',delegate_request:'请求文字模型',
 delegate_ready:'文字结果返回',delegate_sent:'向 Live 回传建议',delegate_ack:'Live 确认收到',delegate_cancel:'委派撤销',
 delegate_spoken:'回执后检出实播',delegate_unheard:'未检出回传后的播音',delegate_control_failed:'委派控制失败',delegate_bill:'用量回执缺失',
 delegate_limit:'委派回答超长',delegate_receipt:'委派结果不完整',delegate_failed:'委派请求失败',waiting_audio:'检出等待语',waiting_expired:'等待后未接答',
 partial:'首次非空识别',final:'识别定稿',loop:'防重复',fallback:'判停回退',start:'开始',end:'结束',ready:'就绪',first_delta:'首段文本',first_chunk:'首个音频包',first_voice:'有效起声',
 cancel:'撤回',late:'迟到数据',release:'放行',detected:'检出发言结束',hold:'等待',resume:'恢复',truncated:'截断',
 probe:'自检',probe_reused:'沿用自检',idle:'等待释放',wait:'待播',continued:'继续听',revoked:'撤回待播',
 withdrawn:'撤销旧稿',open:'开口许可',reheard:'复核整句',yield:'准备让话',expired:'等待到期',context:'补充语境',inherited:'继承语境'}
const types={
 'turn.end':['vad','检测到句末'],'voice.start':['input','客户发声'],'asr.final':['asr','识别定稿'],
 'audio.ready':['response','音频就绪'],'play.end':['playback','播放完成'],'input.clip':['input','送入录音'], 'label.criterion':['rule','判据起点'],'label.early':['rule','抢答判定'],
 'label.continuation':['rule','客户续说'],'label.response':['rule','原判结果'],'label.end':['rule','客户句末'],
 'realtime.setup':['setup','连接就绪'],'realtime.ready':['setup','网关就绪'],'realtime.preload':['setup','独立自检'],
 'realtime.probe.reused':['setup','沿用自检'],'realtime.idle':['setup','等待释放'],'realtime.detected':['vad','检出发言结束'],
 'realtime.responding':['response','开始回答'],'realtime.chunk':['response','首个下行包'],'play.start':['playback','进入播放帧'],
 'play.clear':['playback','清空播放'],'play.stop':['playback','停播'],'output.first':['playback','有效起声'],
 'answer':['response','生成文字'],'heard':['asr','识别文字'],'local.recognition':['asr','本机识别'],
 'realtime.ended':['capture','会话结束'],'realtime.processed':['capture','检测进度'],'realtime.frames':['capture','帧耗时'],
 'realtime.frame.peak':['capture','窗口峰值'],'realtime.omitted':['capture','事件已折叠']
}
function legacyType(type){
 if(Object.hasOwn(types,type))return types[type]
 if(type.startsWith('realtime.gate.')){
  const action=type.slice(type.lastIndexOf('.')+1)
  return ['vad',verbs[action]||'门控通知']
 }
 const metric=/^metric\.(asr|answer|tts|wav)$/.exec(type)
 if(metric)return [metric[1]==='answer'?'llm':metric[1],'请求耗时']
 if(type.startsWith('label.capture.'))return ['capture','收音结束']
 if(/^(sip|rtp|phone)\./.test(type))return ['protocol','电话事件']
 return ['capture','原始事件']
}

function legacy(e,seq){
 const code=e.type||''
 if(code==='metric.heap')return null
 const [stage,name]=legacyType(code)
 const setup=stage==='setup'
 const source=code.startsWith('label.')?'label':code.startsWith('realtime.')?'gateway':'legacy'
 const cancelled=['play.clear','realtime.gate.revoked','realtime.gate.withdrawn'].includes(code)
 return {seq,stage,name,code,source,ms:setup?null:e.ms,clock:setup?'unknown':'media',
  status:cancelled?'cancelled':'legacy',text:e.text,raw:true}
}

const lanes={rule:'boundary',input:'boundary',vad:'gate',playback:'audio',asr:'engine',llm:'engine',response:'engine',tts:'engine',wav:'engine'}
export const laneNames={boundary:'输入与判据',gate:'判停与门控',engine:'识别与生成',audio:'媒体播放',other:'其他事件'}
const mediaTime=e=>Number.isFinite(e.ms)&&e.ms>=0&&(!e.clock||e.clock==='media')
const measuredTime=e=>e.status==='observed'&&mediaTime(e)
export function isVoice(e){
 if(e.code==='output.first')return mediaTime(e)&&e.status==='legacy'
 return e.event==='first_voice'&&measuredTime(e)&&!e.withdrawn
}

// 排序前按采集次序处理撤回。不同事件可能共享一个 20 ms 帧，不能只用媒体时间判断先后。
function structured(points){
 const cancelled=new Set()
 return points.map(p=>{
  if(p.event==='cancel'&&p.generation!=null)cancelled.add(p.generation)
  const withdrawn=p.event==='first_voice'&&cancelled.has(p.generation)
  return {...p,withdrawn,name:verbs[p.event]||'阶段记录',code:p.stage+'.'+p.event}
 })
}

export function omissionNotice(result){
 const trace=result?.trace
 const count=(trace?.dropped||0)+(trace?.legacyDropped||0)
 const omitted=trace?.omitted||trace?.points?.some(p=>p.event==='omitted')||
  result?.events?.some(e=>e.type==='realtime.omitted')
 if(!count&&!omitted)return ''
 return '部分记录已截断、折叠或无法精确归属'+(count?'（'+count+' 条）':'')+'。没有记录不能证明事件未发生。'
}

// 输入由 extract 按媒体时间升序排列。过滤后仍保持此顺序，重复时间取最后一条。
export function eventAt(timed,ms){
 let lo=0,hi=timed.length
 while(lo<hi){
  const mid=(lo+hi)>>>1
  if(timed[mid].ms<=ms)lo=mid+1
  else hi=mid
 }
 return timed[lo-1]
}

export function extract(result){
 const trace=result?.trace,events=result?.events||[]
 const points=structured(trace?.points||[])
 const voices=new Set(points.filter(isVoice).map(e=>e.ms))
 const originals=events.map(legacy).filter(Boolean)
 // 结构化事件与旧日志互为旁证。原始消息独立保留，只有同域的录音坐标才画上时间轴。
 for(const e of originals){
  if(points.length&&['setup','asr','llm','tts','wav','response','vad','playback'].includes(e.stage)
    &&!['answer','heard','play.clear'].includes(e.code))e.supplement=true
  if(e.code==='output.first'&&!voices.has(e.ms))e.supplement=false
 }
 const joined=[...points,...originals]
 for(const t of result?.turns||[]){
  if(Number.isFinite(t.endMs)&&t.endMs>0)
   joined.push({ms:t.endMs,stage:'rule',name:'计时句末',turn:t.turn,source:'label',clock:'media',status:'observed',code:'turn.end',text:'本轮首声计时起点。'})
 }
 const extra=continuation(result)
 if(extra&&!joined.some(e=>e.code==='turn.end'&&e.ms===extra.end))
  joined.push({ms:extra.end,stage:'rule',name:'续说结束',source:'label',clock:'media',status:'legacy',code:'turn.end',text:'实际评分使用的续说终点。'})
 return joined.sort((a,b)=>(a.ms??-1)-(b.ms??-1)).map((e,id)=>({...e,id,lane:lanes[e.stage]||'other'}))
}
export function diagnosis(result,events){
 const hasVoice=events.some(isVoice)
 const last=events.findLast(e=>e.status==='cancelled')
 if(result?.verdict==='SILENT'&&!hasVoice){
  if(last&&!events.some(e=>e.ms>last.ms&&['realtime.gate.open','play.start'].includes(e.code)))
   return {at:last.id,tone:'warn',label:'撤回后未见起声',text:'未见后续放行或有效声音。请检查是否重新生成、取得许可并发出音频。'}
  const chunk=events.findLast(e=>e.event==='first_chunk'&&measuredTime(e)||e.code==='realtime.chunk')
  return {at:chunk?.id,tone:'warn',label:chunk?'已收到包，未见有效声':'观察窗内未检出有效声音',text:'核对末端录音、下行、放行和采集截止位置。缺失的事件不能直接证明故障原因。'}
 }
 const p=continuation(result)
 if(p?.stage)return {at:events.find(e=>e.code==='label.early')?.id,tone:'warn',label:p.stage==='pause'?'停顿内抢答':'续说中抢答',text:'抢答与同时有声分开核对。实播重叠 '+p.joint+' ms。'}
 if(p?.continued)return {at:events.find(e=>e.code==='realtime.gate.continued'||e.event==='continued')?.id,
  label:'已等到续说',text:(p.reheard?'有整句复核记录。':'未见整句复核记录。')+'接话时序与回答内容需分别核对。'}
 if(result?.verdict==='ERROR')return {tone:'warn',label:'执行异常',text:'请检查已留下的阶段和录音。执行失败不等于回答错误。'}
 return {label:'按录音复核',text:'点事件从前 300 ms 起听，音频首包、进入播放帧与真正起声分别记录。'}
}
export function setupValue(result){
 const t=result?.trace?.points?.find(p=>p.stage==='setup'&&p.event==='ready'&&p.status==='observed'&&Number.isFinite(p.durationUs)&&p.durationUs>=0)
 return t?t.durationUs/1000:preparation({take:{result}}).ms
}
export const sec=ms=>Number.isFinite(ms)?(ms/1000).toFixed(3)+' s':'—'
export function lanePoints(events,length){
 return events.filter(e=>Number.isFinite(e.ms)&&e.ms>=0&&e.ms<=length&&!e.supplement)
}
export function phaseStats(result){
 const groups={setup:[],asr:[],llm:[],tts:[],wav:[],playback:[]}
 const setup=setupValue(result)
 if(setup!==null)groups.setup.push({ms:null,value:setup})
 const points=result?.trace?.points||[]
 // 每代只保留一个已观测首包。撤回或首次有效起声即关闭该代，迟到和重复包不能重新打开。
 const chunks=new Map(),closed=new Set()
 for(const p of points){
  if(p.status==='observed'&&p.event==='end'&&['asr','llm','tts','wav'].includes(p.stage)&&
     Number.isFinite(p.durationUs)&&p.durationUs>=0){
   groups[p.stage].push({ms:p.ms,value:p.durationUs/1000,turn:p.turn,span:p.span})
  }
  const id=p.generation
  if(id==null||closed.has(id))continue
  if(p.event==='cancel'){closed.add(id);continue}
  if(!measuredTime(p))continue
  if(p.event==='first_chunk'&&!chunks.has(id))chunks.set(id,p)
  if(p.event!=='first_voice')continue
  closed.add(id)
  const start=chunks.get(id)
  if(!start||start.ms>p.ms||start.seq>p.seq)continue
  if(start.turn!=null&&p.turn!=null&&start.turn!==p.turn)continue
  groups.playback.push({ms:p.ms,value:p.ms-start.ms,turn:p.turn})
 }
 // 旧版只认协议明确规定单位的单次完整 HTTP 耗时，不反推首词元。
 if(!points.length)for(const e of result?.events||[]){
  const m=/^metric\.(asr|answer|tts|wav)$/.exec(e.type)
  if(m&&/^\d{1,7}$/.test(e.text))groups[m[1]==='answer'?'llm':m[1]].push({ms:e.ms,value:Number(e.text)})
 }
 return groups
}
