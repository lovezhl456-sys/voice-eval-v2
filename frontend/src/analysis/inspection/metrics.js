import {dimensions,delayOf,quant,recorded,validOutcome} from './data.js'

// 每一个数值都由同一份明细计算。命中、分母内其他项与排除项使用互斥状态。
const entry=(cell,state,reason='',turn=null,value=null,note='')=>({cell,state,reason,turn,value,note})
export const from=(key,title,description,entries,unit='通',format=null)=>{
 const count=entries.filter(x=>x.state==='hit').length
 const total=entries.filter(x=>x.state!=='out').length
 return {key,title,description,entries,unit,count,total,display:format??(total?count+' / '+total:'—')}
}
const rule=(k,label,desc,list,match,excluded=()=>'',unit='通')=>from(k,label,desc,list.map(c=>{
 const why=excluded(c)
 return entry(c,why?'out':match(c)?'hit':'in',why)
}),unit)
const mark=(k,title,desc,rows,matching)=>from(k,title,desc,rows.map(r=>entry(r.second||r.first,
 matching(r)?'hit':'in',r.second?.official?.reason||'',null,null,r.row.change)),'题次')
const delay=(key,label,turns,field,q=.95)=>{
 const points=turns.map(t=>{
  const d=delayOf(t,field),confirmed=field==='voiceMs'||validOutcome(t.h?.outcome)
  const reason=!t.needsAnswer?'不要求回答':t.uncertain?'起止待核':!Number.isFinite(t.voiceMs)?'无可核首声':
   t.voiceMs<t.endMs?'提前开口':!confirmed?'尚无人工确认':d==null?'未确认听点':''
  return entry(t.call,reason?'out':'hit',reason,t.turn,reason?null:d)
 })
 const xs=points.filter(p=>p.state==='hit').map(p=>p.value)
 return from(key,label,'基于本机实播测量。逐轮用户末音至目标听点，排除提前、边界不明、无声或无相应证据的轮次。内容与结果只统计人工确认，候选在下方单列。',points,'轮',xs.length?quant(xs,q)+' ms':'—')
}
export function metrics(view){
 const {rows,calls,times,sides,turns}=view
 const m={}
 let lane=null
 const put=v=>{if(lane)v.lane=lane;m[v.key]=v}
 const applicable=c=>c.state?.eligible&&c.state.scan?'':!c.done?'未完成':c.state?.note||'未核验双轨'
 const labeled=c=>['WAIT','REPLY'].includes(c.item.group)
 const complete=c=>c.done?'':'未完成'
 const planned=c=>c.run?'':'缺测'
 put(rule('done','执行完成','所选报告内已完成的实际录音，含本次引用的旧结果。执行成功不代表内容正确。',calls,c=>c.done))
 put(rule('failed','执行失败','保留失败记录，单列于行为退步。未投递和待核不计为成功。',calls,c=>c.failed))
 put(rule('pending','待执行或缺测','包括排队、取消、缺测和尚未结束的通话。',calls,c=>!recorded(c.run)))
 put(rule('reuse','引用原通话','复用原始运行编号的结果不增加独立样本。',calls,c=>c.official?.reused,planned))
 put(rule('local','已定位录音','已通过完整性校验、完成本机转写和逐词定位的通话。无字词证据时，不填造要点。',calls,c=>!!c.current,complete))
 put(rule('early','原判抢答','原始判定的抢答次数。分母是报告计划的通话，含失败，不是可判样本抢答率。',calls,c=>c.early))
 put(rule('errorLoss','失败引起的退步','原规则标为退步的题次中，对侧执行失败的项。',rows.map(x=>x.second||x.first),
  c=>c.failed,c=>c.item.row.change==='REGRESSED'?'':'原判未标退步','题次'))
 put(mark('original','原规则退步','按原结论，执行失败也可能造成退步。',rows,r=>r.row.change==='REGRESSED'))
 put(mark('fixedTime','仅见时序改善','原规则显示修复，但在当前内容与时序范围没有充分修复证据。',rows,r=>r.row.change==='FIXED'&&r.behavior!=='修复'))
 put(mark('known','行为共同可判','两侧均有当前验收范围允许的判据。排除原因见对应通话。',rows,r=>r.behavior&&r.behavior!=='不可判'))
 put(mark('unknown','行为待核','原规则下缺少可判回答、原判待核、执行失败或缺测等情况。',rows,r=>!r.behavior||r.behavior==='不可判'))
 for(const [name,word] of [['lost','退步'],['fixed','修复']])put(rule(name,'行为'+word,'以原报告的行为共同可判题次为分母。机器意见与本页人工核对不会改写原判。',
  rows.map(r=>r.second||r.first),c=>c.item.behavior===word,c=>c.item.behavior&&c.item.behavior!=='不可判'?'':c.official?.reason||'未形成同题比较','题次'))
 put(rule('ceiling','达到收音上限','只取已完成的等待后接话和直接接话题。选区后达到 20 秒上限只说明需要核对结尾。',calls,
  c=>c.run.result?.events?.some(e=>e.type==='label.capture.LIMIT'),c=>labeled(c)?complete(c):'非标注接话题'))
 put(rule('tail','结尾待复听','已完成记录中有窗口截尾、上限或末尾不足 480 毫秒静音。不是已确认漏答。',calls,c=>c.risks.has('tail'),complete))
 put(rule('boundary','末音待核','客户在判据终点后仍被检测到发声，需复听。',calls,c=>c.risks.has('boundary'),complete))
 for(const [k,title] of [['gap','超过 1 秒空白'],['level','低音量或疑似削波'],['text','仅有文字'],['sound','仅有实播'],['dispute','人机分歧'],['revised','核对要点变更']]){
  put(rule(k,title,'选择这些通话核对音轨、转写和具体轮次。一个通话可有多个风险。',calls,c=>c.risks.has(k),applicable))
 }
 put(rule('risks','有待核线索','按通话去重，包括抢答、原判异常、执行错误和本机分析风险。',calls,c=>c.failed||c.risks.size>0||!['PASS','TIMELY'].includes(c.v),c=>recorded(c.run)?'':'未投递'))
 put(rule('verifiable','双轨可核','当次实际输入和原声逐样点核对，核实助手轨、时长与授权范围。',calls,c=>!!c.state?.scan,complete))
 const clock=times.filter(t=>t.common)
 const points=(i)=>times.map(t=>entry(t.item.cells[i]||t.item.first,t.common?'hit':'out',t.reasons.filter(Boolean).join('、'),t.turn,t.values[i]??null))
 for(let i=0;i<sides.length;i++){
  const side=sides[i],k=side[0]?.side||'A'
  lane=k
  put(rule('ok'+k,k+' 执行完成','以此侧报告范围内的全部计划通话为分母。',side,c=>c.done))
  put(rule('early'+k,k+' 原判抢答','本侧全部题次中原判抢答，含静默题。等待后接话子集另列。',side,c=>c.early))
  put(rule('failed'+k,k+' 执行失败','按本侧全部计划通话统计。',side,c=>c.failed))
  put(rule('rush'+k,k+' 抢答','此侧等待后接话题中检出的原始抢答。包含未判题。',side,c=>c.early,c=>c.item.group==='WAIT'?'':'非等待后接话'))
  put(rule('judgeable'+k,k+' 单路可判抢答','仅纳入本侧明确可判、已完成且有助手轨的等待后接话题。',side,c=>c.early,c=>c.item.group!=='WAIT'?'非等待后接话':c.known?'':c.failed?'执行失败':'需复听'))
  put(rule('common'+k,k+' 共同可判抢答','两侧都能判定的等待后接话题。对侧缺证时，其他页已发现的抢答仍然保留。',side,c=>c.early,c=>c.item.group!=='WAIT'?'非等待后接话':c.item.common?'':c.item.cells.filter(z=>!z.known).map(z=>z.side+(z.failed?' 执行失败':' 需复听或缺测')).join('、')))
  put(rule('reply'+k,k+' 按时接话','标注等待后接话与直接接话，分母含执行失败。只按时序核对。',side,c=>c.v==='TIMELY'||c.v==='PASS'||(c.v==='WRONG'&&c.item.group==='REPLY'&&Number.isFinite(c.run.result.firstMs)&&c.run.result.firstMs>=0&&c.run.result.firstMs<=3000),c=>labeled(c)?'':'非标注接话题'))
  put(rule('full'+k,k+' 共同可判范围','标注接话题中，所选各路均有实播判定的题次。',side,c=>c.item.common,c=>labeled(c)?'':'非标注接话题'))
  for(const q of [50,95]){
   const vals=clock.map(t=>t.values[i])
   const p=points(i)
   put(from('p'+q+k,k+' 首声 P'+q,'沿用原报告话轮和判据，按共同可计时轮次线性插值。排除项不会按 0 毫秒统计。',p,'轮',vals.length?quant(vals,q/100)+' ms':'—'))
  }
  for(const [field,title] of [['voiceMs','实测首声'],['usefulMs','确认有效内容'],['keyMs','确认关键结果']]){
   for(const p of [50,95])put(delay(field+p+k,k+' '+title+' P'+p,turns.filter(t=>t.call.side===k),field,p/100))
  }
 }
 for(const c of sides){
  const k=c[0].side
  lane=k
  for(const [field,title] of [['usefulMs','有效内容候选'],['keyMs','结果候选']]){
   const items=turns.filter(t=>t.call.side===k).map(t=>{
    const d=delayOf(t,field)
    const why=!t.needsAnswer?'无需回答':t.h?'已有人工意见':t.uncertain?'边界待核':d==null?'未定位可靠候选':''
    return entry(t.call,why?'out':'hit',why||t.source,t.turn,why?null:d)
   })
   const xs=items.filter(x=>x.state==='hit').map(x=>x.value)
   for(const p of [50,95])put(from('auto'+field+p+k,k+' '+title+' P'+p,'从末音到候选听点，未人工确认，不参与正式延迟统计。排除无证据和已人工复核的轮次。',items,'轮',xs.length?quant(xs,p/100)+' ms':'—'))
  }
 }
 lane=null
 if(sides.length===2){
  put(from('slower','对侧更慢','同一话轮的首声等待时间逐轮相减。正值表示对侧更慢。',times.map(t=>
   entry(t.item.second,t.common?t.values[1]>t.values[0]?'hit':'in':'out',t.reasons.filter(Boolean).join('、'),t.turn,t.common?t.values[1]-t.values[0]:null)),'轮'))
 }
 for(const [k,title,fn]of [
  ['cutConfirmed','人工确认结尾缺失',t=>t.h?.playback==='CUT'],
  ['completeConfirmed','人工确认播完',t=>t.h?.playback==='COMPLETE'],
  ['proposals','已定位要点候选',t=>t.usefulMs!=null&&!t.h],
  ['results','已定位结果候选',t=>t.keyMs!=null&&!t.h],
  ['checked','人工已核',t=>!!t.h],['accepted','人工确认有效',t=>validOutcome(t.h?.outcome)],
  ['models','模型已判断',t=>t.m&&!t.m.guarded],['uncertain','仍待复核',t=>!t.h||t.h.outcome==='UNKNOWN'],
  ['disagree','判断不一致',t=>t.h&&t.m&&t.h.outcome!==t.m.outcome]
 ]){
  put(from(k,title,'分母为已完成音轨检查、需要回答的轮次。模型与候选只供参考，人工结论独立保留。',turns.map(t=>entry(t.call,!t.needsAnswer?'out':fn(t)?'hit':'in',t.needsAnswer?'':'不要求作答',t.turn)),'轮'))
 }
 for(const [id,label]of Object.entries(dimensions)){
  put(from('dim'+id,label,'需要回答的轮次中，人工否定优先，尚未复核的模型疑点另列。',turns.map(t=>{
   const human=t.h?.ratings[id],auto=t.m?.ratings[id]
   return entry(t.call,!t.needsAnswer?'out':(human||auto)==='NO'?'hit':'in',
    !t.needsAnswer?'无需回答':human==='NO'?'人工确认问题':!human&&auto==='NO'?'模型疑点':human?'已人工复核':'未确认',t.turn)
  }),'轮'))
 }
 // 题次与配对差值属于 A 对候选。承载数据的第二列不能用作单侧过滤。
 for(const metric of Object.values(m)){
  if(view.job.paired&&(metric.unit==='题次'||metric.key==='slower'))metric.paired=true
 }
 return m
}
