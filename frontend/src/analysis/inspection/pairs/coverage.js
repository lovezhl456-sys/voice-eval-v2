// 各项均先形成名单，再数题次。冻结的是进入时的范围，人工覆盖随有效修订变化。
export const titles={
 all:'全部题次',original:'原规则可判',both:'双侧人工明确',overlap:'两者重合',added:'仅人工补足',missing:'仍缺判断',
 one:'仅一侧明确',neither:'双侧均待核',open:'人工未完成',previous:'原来已完成',fresh:'本次新完成',expired:'修订后失效',
 bothCues:'双侧有听点',oneCue:'单侧有听点',manual:'需手动定位',bothLocal:'双侧有本机结果',
 warning:'用户选区提示',gap:'语义证据缺项',tail:'助手结尾风险',rubric:'要点待核',stale:'依据已变化',
 complete:'双侧播出完整',capture:'需核对补采',blocked:'缺少配对条件',draft:'关联草稿',approved:'语义已核准'
}
export function coverage(rows,initial,completed=initial){
 const buckets=Object.fromEntries(Object.keys(titles).map(k=>[k,[]]))
 const runs=new Set(),inputs=new Set()
 const add=(k,row)=>buckets[k].push(row)
 const totals={failed:0,timing:0,calls:0,turns:0,explicit:0,positive:0,complete:0,cut:0,none:0,pending:0,unmarked:0,referenced:0}
 for(const r of rows){
  const was=initial.has(r.id)
  add('all',r)
  if(r.original)add('original',r)
  if(r.both){
   add('both',r);add(r.original?'overlap':'added',r)
   if(!was)add('fresh',r)
  }else{
   add('open',r)
   if(!r.original)add('missing',r)
   if(r.one)add('one',r)
   else if(!r.blocked)add('neither',r)
   if(completed.has(r.id))add('expired',r)
  }
  if(was)add('previous',r)
  if(!r.blocked){
   add(['manual','oneCue','bothCues'][r.cues],r)
   if(r.local===2)add('bothLocal',r)
  }else add('blocked',r)
  if(r.missingRule)add('rubric',r)
  if(r.source?.warning)add('warning',r)
  if(r.source?.gap)add('gap',r)
  if(r.source?.draft&&!r.source.approved)add('draft',r)
  if(r.source?.approved)add('approved',r)
  if(r.tail)add('tail',r)
  if(r.finished)add('complete',r)
  if(r.stale)add('stale',r)
  if(r.reason==='failed'||r.blocked==='双轨或投递依据不足'||r.blocked==='轮次缺失或无法对应')add('capture',r)
  for(const s of r.sides){
   totals.calls++
   if(s.binding?.input)inputs.add(s.binding.input)
   if(s.c.failed)totals.failed++
   if(s.c.known)totals.timing++
   if(s.c.reused)totals.referenced++
   if(!s.binding||runs.has(s.binding.run))continue
   runs.add(s.binding.run)
   totals.turns+=s.turns.length
   totals.explicit+=s.valid.length
   totals.positive+=s.positive
   totals.complete+=s.complete
   totals.unmarked+=s.turns.length-s.current.length
   for(const t of s.current){
    const value=t.last.value.playback
    if(value==='CUT')totals.cut++
    else if(value==='NONE')totals.none++
    else if(value!=='COMPLETE')totals.pending++
   }
  }
 }
 return {buckets,totals,inputs:inputs.size,runs:runs.size}
}
function turnSummary(side,t){
 const value=side.current.includes(t)?t.last.value:null
 const cue=t.result?.cue
 return {turn:t.turn,rule:t.rule?.revision??null,opinion:t.last?.revision??null,
  explicit:side.valid.includes(t),outcome:value?.outcome??null,playback:value?.playback??null,
  endMs:t.uncertain?null:t.endMs??null,voiceMs:t.voiceMs??null,lastMs:t.lastMs??null,
  candidateUsefulMs:cue?.useful?.ms??null,candidateKeyMs:cue?.key?.ms??null,
  manualUsefulMs:value?.usefulMs??null,manualKeyMs:value?.keyMs??null}
}
// 局部序号只在本份清单内有效，不导出可跨批关联的投递、输入、题名或私人意见。
export function redacted(stats){
 const alias=()=>{const values=new Map();return k=>{if(!k)return null;if(!values.has(k))values.set(k,values.size+1);return values.get(k)}}
 const input=alias(),run=alias()
 const items=stats.buckets.all.map(r=>({
  number:r.item.n,round:r.item.row.round,original:r.original,both:r.both,blocked:r.blocked,reason:r.reason,
  link:r.source?.state??null,approval:r.source?.approved??null,
  sides:r.sides.map(s=>({side:s.c.side,sourceSlot:s.binding?.slot,run:run(s.binding?.run),input:input(s.binding?.input),
   reference:!!s.c.reused,local:s.local,tail:s.tail,failed:!!s.c.failed,timing:s.c.known,turns:s.turns.map(t=>turnSummary(s,t))}))
 }))
 const lists=Object.fromEntries(Object.entries(stats.buckets).map(([k,list])=>[k,{title:titles[k],numbers:list.map(r=>r.item.n)}]))
 return {scope:'人工补证 · 仅供诊断',totals:stats.totals,inputs:stats.inputs,runs:stats.runs,lists,items}
}
