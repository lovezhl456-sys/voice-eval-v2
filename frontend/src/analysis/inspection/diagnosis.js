// 同一时钟、同一话轮或同一回答代次才允许相减。时间相邻本身不构成因果。
export function diagnosis(c){
 const r=c.run?.result, notes=[]
 if(!r)return {notes,spans:[],hasGateway:false,events:0}
 const events=r.events||[],points=r.trace?.points||[]
 const at=name=>events.find(x=>x.type===name)?.ms
 const mark=(label,stage,why,check,ms,confidence='线索',duration=null)=>notes.push({label,stage,why,check,ms,confidence,duration})
 if(c.failed)mark('执行失败','接入',r.error||'没有可用的执行结果。','核对最后一条已收事件与同版补测，不能据此断言模型答错。',events.at(-1)?.ms,'已记录')
 if(c.early){
  const early=at('label.early')??at('window.early')??at('output.first')
  const more=at('label.continuation')
  mark(more!=null&&early!=null?(early<more?'停顿内抢答':'续说时抢答'):'提前出声','接话',
   '采集端记录了提前出声。','对听客户与助手轨，区分新回答和上一轮残留。核对标注边界。',early,'原判')
 }
 if(c.v==='MISSED'||c.v==='MISSTOP')mark(c.v==='MISSED'?'旧声停得慢':'可能误停','播放',
   Number.isFinite(r.stopMs)?'原判停声用时 '+r.stopMs+' ms。':'未确认旧回答的停止边界。','对照插话、播放清空和旧回答尾音。',at('window.cue')??at('play.clear'),'原判')
 if(c.risks.has('boundary'))mark('末音边界有疑点','采集','标注终点后仍检出客户声音。','先核对续说终点，缺少可靠末音时暂不计有效等待。',at('label.uncertain'),'已记录')
 if(c.risks.has('tail'))mark('录音结尾待核','采集',at('label.capture.LIMIT')!=null?'达到选区后 20 秒收音上限。':'录音末端仍可能有声音。',
   '听末尾是否完整。到达上限不等于漏答，不能直接断言合成失败。',Math.max(0,r.durationMs-1100),'已记录')
 if(c.risks.has('text'))mark('有文字但未检出实播','播放','检测到返回文字，未检出持续的助手声音。','核对撤回、合成、放行与接听端波形。',at('play.clear')??at('play.release'))
 if(c.risks.has('gap'))mark('回答间有长空白','播放','助手轨的最长内部空白为 '+c.quality.assistant.maxGapMs+' ms。','多轮时先排除用户正常追问和轮间等待。',c.quality.assistant.gapAtMs)
 if(c.risks.has('level'))mark('音量或削波风险','采集',c.quality.clipping?'助手轨有连续饱和样点。':'助手峰值偏低。','先听原声，再确认是否影响理解。',c.quality.assistant.firstMs)
 if(c.v==='SILENT'||c.v==='LATE')mark(c.v==='SILENT'?'未听见回答':'起声超时','接话',
    '原判未在时限内收到有效声音。','检查实际末音、撤回和首包，超出观察窗的声音另列。',at('label.end')??at('window.end'),'原判')
 const intervals=[
  ['continuation_wait','commit_final','继续收音','判停','turn'],
  ['continuation_wait','commit_draft','继续收音','判停','turn'],
  ['commit_final','llm_first','定稿至首段文字','生成','turn'],
  ['tts_request','tts_audio','请求合成至返回','合成','turn'],
  ['delegate_request','delegate_ready','委派至返回','委派','turn'],
  ['first_chunk','first_voice','音频首包至有效起声','播放','generation']
 ]
 const spans=[]
 for(const [a,b,label,stage,k]of intervals){
  const from=new Map()
  for(const p of points){
   if(p[k]==null)continue
   const idx=[p.clock==='media'?'local':p.source,p.clock,p[k]].join('/')
   if(['withdraw','cancel','resumed','withdrawn','revoked'].includes(p.event))from.delete(idx)
   if(p.event===a)from.set(idx,p)
   if(p.event!==b||!from.has(idx))continue
   const start=from.get(idx);from.delete(idx)
   const field=p.clock==='gateway'?'valueMs':'ms'
   if(!Number.isFinite(start[field])||!Number.isFinite(p[field])||p[field]<start[field])continue
   const duration=p[field]-start[field]
   spans.push({label,stage,ms:start.ms,to:p.ms,clock:p.clock,source:p.source,duration,turn:p[k],events:a+' → '+b})
  }
 }
 // 旧网关有时未上报话轮 ID。仅标相邻两条同钟记录间的间距，禁止归入分轮耗时。
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i]
  if(a.source!=='gateway'||b.source!=='gateway'||a.clock!=='gateway'||b.clock!=='gateway'||b.seq!==a.seq+1||
   a.turn!=null&&b.turn!=null||!Number.isFinite(a.valueMs)||!Number.isFinite(b.valueMs)||b.valueMs<=a.valueMs)continue
  const spec=intervals.find(x=>x[0]===a.event&&x[1]===b.event)
  if(spec)spans.push({label:spec[2]+' · 相邻记录间隔',stage:spec[3],ms:a.ms,to:b.ms,clock:'gateway',source:a.source,
   duration:b.valueMs-a.valueMs,turn:null,events:a.event+' → '+b.event,unbound:true})
 }
 spans.sort((a,b)=>b.duration-a.duration)
 const longest=spans[0]
 if(longest&&longest.duration>=800)mark(longest.label+' '+longest.duration+' ms',longest.stage,
  (longest.unbound?'未标明同一轮，不能认定为阶段耗时。':'本通可核对的较长区间。')+longest.events+'。','只比较同一时钟下的事件。阶段可能并行，不可相加或直接定责。',longest.ms,longest.unbound?'相邻事件':'阶段定位',longest.duration)
 for(const t of c.turns){
  const v=t.h||(t.m?.guarded?null:t.m)
  if(!v)continue
  if(v.ratings.subject==='NO'||v.ratings.intent==='NO'||v.outcome==='OFF_TOPIC')mark('回答对象或意图不符','语义','第 '+t.turn+' 轮复核有疑点。','先听原声与实播，再查识别、上下文和回答。仅靠复核转写无法定位内部模型。',t.voiceMs,t.h?'人工意见':'模型建议')
  if(v.ratings.conditions==='NO'||v.ratings.correction==='NO'||v.outcome==='PARTIAL')mark('条件或改口遗漏','语义','第 '+t.turn+' 轮有部分要求未得到回应。','核对续说、改口及回答是否录全。',t.voiceMs,t.h?'人工意见':'模型建议')
 }
 const hasGateway=points.some(p=>p.source==='gateway')
 if(!hasGateway&&(c.failed||c.early||['LATE','SILENT','MISSED'].includes(c.v)))mark('内部阶段证据不足','缺证','仅凭工作台收发与波形无法确定被测方内部原因。','请相应项目提供同一轮次的事件。未上报不等于未执行。',null,'待核')
 return {notes,spans,hasGateway,events:points.length}
}
