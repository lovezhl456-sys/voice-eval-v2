// 指标使用原始投递 ID、题目指纹和遍次。引用结果没有新的采集时间，不参与独立重试。
export const groups={WAIT:'等待后接话',REPLY:'直接接话',OPEN:'普通问答',MULTI:'多轮对话',HOLD:'应当等待',ACTION:'动作核对',ASR:'原话识别'}
export const dimensions={intent:'最终意图',subject:'回答对象',conditions:'有效条件',correction:'改口与撤回',context:'前文一致',coverage:'完整回应',clarification:'必要澄清',grounding:'事实与承诺'}
export const decisions={DIRECT:'有效回应',CLARIFY:'必要澄清',GENERAL:'仅应声或泛答',PARTIAL:'部分遗漏',OFF_TOPIC:'对象或意图错误',UNKNOWN:'待核',NO_AUDIO:'没有回答',HOLD:'按要求等待'}
export const playback={COMPLETE:'已播完整',CUT:'结尾缺失',UNKNOWN:'是否完整待核',NONE:'没有实播'}
export const ratings={YES:'符合',NO:'不符合',UNKNOWN:'待核',NA:'不适用'}
export const timeName={endMs:'用户末音',voiceMs:'实播首声',usefulMs:'首个有效内容',keyMs:'关键结果'}
export const recorded=x=>['DONE','FAILED'].includes(x?.status)
export const validOutcome=v=>['DIRECT','CLARIFY'].includes(v)
export const knownVerdict=x=>['PASS','TIMELY','SILENT','LATE','EARLY','WRONG'].includes(x)
export const key=r=>JSON.stringify([r.sample,r.fingerprint,r.round])
export function quant(values,p=.5){
 if(!values.length)return null
 const xs=values.slice().sort((a,b)=>a-b),i=(xs.length-1)*p,j=Math.floor(i)
 return Math.round(xs[j]+(xs[Math.ceil(i)]-xs[j])*(i-j))
}
export const steadyState=s=>['COMPLETED','PARTIAL','FAILED','CANCELLED','INTERRUPTED'].includes(s)
const labelType={WAIT_REPLY:'WAIT',REPLY:'REPLY',WAIT:'HOLD',ASR:'ASR'}
export function classify(row,sample){
 if(sample?.labelScope)return labelType[sample.labelScope]||'ACTION'
 if(row.mode==='BACKCHANNEL')return 'ACTION'
 return groups[row.mode]?row.mode:'OPEN'
}
export function evidence(run,state){
 const tasks=state?.tasks||[]
 const current=tasks.find(t=>t.local)
 const signal=state?.scan
 const quality=signal?.quality
 const risks=new Set()
 const events=run?.result?.events||[]
 if(quality?.tailRisk||events.some(e=>['label.capture.LIMIT','window.clipped'].includes(e.type)))risks.add('tail')
 if(quality?.boundaryRisk||events.some(e=>e.type==='label.uncertain'))risks.add('boundary')
 if(quality?.textOnly)risks.add('text')
 if(quality?.audioOnly)risks.add('sound')
 if(quality?.clipping||quality?.low)risks.add('level')
 if(quality?.assistant?.maxGapMs>=1000)risks.add('gap')
 if(state?.note&&run?.status==='DONE')risks.add('source')
 if(tasks.some(t=>['FAILED','INTERRUPTED'].includes(t.state)))risks.add('error')
 const turns=(signal?.turns||[]).map(slice=>{
  const i=slice.turn
  const result=current?.local.turns.find(t=>t.slice.turn===i)
  const judge=tasks.find(t=>t.result&&t.source===current?.id&&t.turn===i)
  const rule=state.rubrics.find(r=>r.turn===i),last=state.opinions.find(r=>r.turn===i)
  const human=last?.value.rubricVersion===(rule?.revision||0)?last:null
  const h=human?.value,m=judge?.result.evidence
  if(last&&!human)risks.add('revised')
  if(h&&m&&!m.guarded&&h.outcome!=='UNKNOWN'&&m.outcome!=='UNKNOWN'&&h.outcome!==m.outcome)risks.add('dispute')
  const conclusion=h||(m?.guarded?null:m)
  if(conclusion&&!validOutcome(conclusion.outcome)&&!['HOLD','UNKNOWN'].includes(conclusion.outcome))risks.add('content')
  if(!slice.voiceMs&&slice.voiceMs!==0&&slice.needsAnswer)risks.add('silence')
  const source=human?'人工':judge&&!m?.guarded?'模型':result?'本机候选':'声学检查'
  const cue=judge&&!m?.guarded?judge.result.cue:result?.cue
  const usefulMs=h?h.usefulMs:cue?.useful?.ms??null
  const keyMs=h?h.keyMs:cue?.key?.ms??null
  return {...slice,result,judge,rule,last,human,h,m,source,cue,usefulMs,keyMs}
 })
 return {tasks,quality,risks,turns,current}
}
export function analyze(job,context=new Map(),catalog=[],history={}){
 const samples=new Map(catalog.map(s=>[s.id,s]))
 const scope=job.scopeAnalysis||{}, candidate=job.candidate||'B'
 const routes=job.paired?['a','b']:['a']
 // 分组由原报告按实际输入确定。组号只在当前列有效，不能以题名、遍次或样本 ID 推断。
 const inputGroups=routes.map((_,i)=>{
  const result=[]
  scope.columns?.[i]?.stability?.forEach((g,n)=>{
   for(const trial of g.trials)for(const row of trial.rows)result[row]=n+1
  })
  return result
 })
 const rows=job.rows.map((row,i)=>{
  const sample=samples.get(row.sample)
  const item={n:i+1,row,sample,group:classify(row,sample),cells:[]}
  item.cells=routes.map((k,s)=>{
   const run=row[k],state=context.get(run?.id)
   const submitted=scope.columns?.[s]?.items?.[i]
   const official=submitted&&submitted.id===(run?.id||'')?submitted:null
   if(state&&(state.run!==run.id||state.sample&&state.sample!==row.sample))throw Error('本次证据与原始投递不符，请刷新原报告。')
   if(state?.type)item.group=state.type
   const v=run?.result?.verdict
   const done=run?.status==='DONE'
   return {item,n:i+1,k,input:inputGroups[s][i]??official?.input,side:s===0?'A':candidate,run,state,official,done,v,early:v==='EARLY',
    failed:run?.status==='FAILED',known:done&&!!run.assistant&&knownVerdict(v),...evidence(run,state)}
  })
  item.first=item.cells[0];item.second=item.cells[1]
  item.common=item.cells.every(c=>c.known)
  item.behavior=item.second?.official?.change
  return item
 })
 const calls=rows.flatMap(r=>r.cells)
 const turns=calls.flatMap(call=>call.turns.map(t=>({...t,call})))
 const sides=routes.map(k=>calls.filter(c=>c.k===k))
 const timeline=scope.timing?.points||[]
 const compared=new Set(scope.timing?.all?.series?.[0]?.order||[])
 const times=timeline.map((p,i)=>({...p,common:compared.has(i),item:rows[p.row]})).filter(p=>p.item)
 const actual=new Set(calls.map(c=>c.run?.target))
 const attempts=new Map(),sources=new Map()
 const identity=(sample,round,target,slot)=>JSON.stringify([sample,round,target,slot])
 for(const a of history.attempts||[]){
  if(!actual.has(a.target))continue
  sources.set(a.id,a.job)
  const id=identity(a.sample,a.round,a.target,a.slot)
  if(!attempts.has(id))attempts.set(id,[])
  attempts.get(id).push(a)
 }
 for(const c of calls){
  c.attempts=attempts.get(identity(c.item.row.sample,c.item.row.round,c.run?.target,c.side))||[]
  const raw=c.state?.job||sources.get(c.run?.id)
  c.reused=!!(c.official?.reused||raw&&raw!==job.id||job.plan.basis&&c.k==='a')
  c.origin=raw||(c.run&&!c.reused?job.id:null)
 }
 return {job,candidate,scope,context,history,rows,calls,sides,times,turns,
         waiting:rows.filter(r=>r.group==='WAIT'),replies:rows.filter(r=>r.group==='REPLY')}
}
export function headline(job){
 const scope=job.scopeAnalysis?.columns
 const rows=job.rows
 const executions=rows.flatMap(r=>job.paired?[r.a,r.b]:[r.a])
 const firstPass=executions.filter(x=>x?.status==='DONE').length
 const failed=executions.filter(x=>x?.status==='FAILED').length
 const lost=rows.filter(r=>r.change==='REGRESSED')
 const errors=lost.filter(r=>r.b?.status==='FAILED').length
 const compared=rows.map((r,i)=>{
  const it=scope?.[1]?.items?.[i]
  return it&&it.id===r.b?.id?it.change:null
 }).filter(x=>x&&x!=='不可判')
 const changed=compared.filter(x=>x==='退步').length
 const pending=executions.length-firstPass-failed
 return {firstPass,failed,total:executions.length,lost:lost.length,errors,changed,pending,compared:compared.length}
}
export function delayOf(t,k){
 if(!Number.isFinite(t.endMs)||!Number.isFinite(t.voiceMs)||!Number.isFinite(t[k])||!t.needsAnswer||t.uncertain||t.voiceMs<t.endMs||t[k]<t.voiceMs)return null
 return t[k]-t.endMs
}
export function activity(c){
 const id=c.current?.id
 return c.tasks.filter(t=>['QUEUED','RUNNING'].includes(t.state)&&(t.step==='LOCAL'||t.source===id))
}
export const riskTitle={tail:'结尾待核',boundary:'句末后仍有声',text:'仅有文字',sound:'仅有音轨',gap:'中途空白',level:'音量风险',silence:'无可核新声',error:'分析中断',source:'证据不足',content:'内容疑点',dispute:'人机分歧',revised:'预期已更新'}
