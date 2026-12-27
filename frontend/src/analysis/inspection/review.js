import {api,dialog,modal,busy,esc,link,toast,chip} from '../../ui.js'
import {dimensions,decisions,ratings,evidence,delayOf,playback} from './data.js'
import {btn,info,ms,secs,pointLabel,status,option,timeLink,dollars} from './format.js'
import {diagnosis} from './diagnosis.js'

const judgement=(v,k)=>!v?'—':ratings[v.ratings[k]]||'—'
const select=(dict,v)=>Object.entries(dict).map(([id,label])=>option(id,label,v)).join('')
const expected={intent:'最终意图',subject:'应答对象',conditions:'有效条件',withdrawn:'已撤回条件',key:'关键结果',forbidden:'禁止行为'}
const sampleLabel={MANUAL:'逐轮复核',RISK:'风险抽样',CONTROL:'对照抽样'}
function jump(label,at,kind=''){
 return '<button type="button" class="ix-pin '+kind+'" '+(Number.isFinite(at)?'data-at="'+at+'"':'disabled')+'><small>'+label+'</small><strong>'+pointLabel(at)+'</strong></button>'
}
function sound(c,t,blind){
 const r=c.run
 const key=t?.keyMs,first=t?.usefulMs
 return '<div class="ix-player"><div class="spread"><label>声道<select id="ixLane">'+
  [['mixed','合听'],['caller','只听用户'],['assistant','只听助手']].filter(([k])=>r[k]).map(([k,v])=>option(k,v,'mixed')).join('')+
  '</select></label><audio controls preload="metadata" id="ixAudio" aria-label="实播录音"></audio></div>'+
  (t?'<div class="ix-positions">'+jump('用户末音',t.endMs)+jump('实际首声',t.voiceMs)+
   (blind?'':jump('首个有效内容',first,'focus')+jump('关键结果',key,'focus'))+'</div>'+
    '<div class="ix-under">'+(t.labelEndMs!=null?jump('标注句末',t.labelEndMs):'')+
    (t.declaredMs!=null&&t.declaredMs!==t.labelEndMs?jump('原判计时点',t.declaredMs):'')+jump('助手末音',t.lastMs)+jump('本轮收音止点',t.stop)+'</div>':'')+
  '<div class="spread"><small>听点前后各 2 秒 · 时间从本通录音开头算起</small>'+
  (blind?'':timeLink(c,t?.voiceMs,t?.turn||1)+link('calls/'+r.id+'/1','原通话','ear','text'))+'</div></div>'
}
function transcript(t){
 if(!t.result)return info('还没有逐词转写。可以直接听双轨，或回到实播复核执行本机分析。')
 return '<div class="ix-text">'+['customer','assistant'].map(k=>{
  const x=t.result[k]
  return '<section><small>'+(k==='customer'?'用户原声':'助手实播')+' · 本机转写</small><p>'+esc(x.text||'未识别到可辨内容')+'</p>'+
   (x.words.length?'<details><summary>逐词听点 · '+x.words.length+'</summary><div class="ix-words">'+x.words.map(w=>'<button data-at="'+w.start+'" type="button" title="'+secs(w.start)+'">'+esc(w.word)+'</button>').join('')+'</div></details>':'')+'</section>'
 }).join('')+'</div>'
}
function rubric(t){
 const v=t.rule?.value||{}
 return '<details class="ix-details" id="ixRule"><summary>同题核对要点 · '+(t.rule?'v'+t.rule.revision:'尚未定义')+'</summary>'+
 '<p>只供工作台人工核对，不传给被测系统或模型。修订后原复核意见保留，需重新核准。</p>'+
 '<form id="ixRuleForm">'+Object.entries(expected).map(([k,name],i)=>'<label>'+name+'<input name="'+k+'" value="'+esc(v[k])+'" maxlength="'+[150,120,240,240,140,240][i]+'"'+(!i?' required':'')+'></label>').join('')+
 '<label class="ix-allow"><input type="checkbox" name="allowClarify" '+(v.allowClarify?'checked':'')+'>允许必要澄清</label><button type="submit">保存为新修订</button></form></details>'
}
function form(t,blind){
 const h=blind?null:t.h,v=t.rule?.value
 const fixed=h?.ratings||{}
 const dict=t.needsAnswer?Object.fromEntries(Object.entries(decisions).filter(([key])=>key!=='HOLD')):
   {HOLD:decisions.HOLD,UNKNOWN:decisions.UNKNOWN,GENERAL:decisions.GENERAL}
 return '<form id="ixOpinion">'+(v?'<div class="ix-rubric">'+Object.entries(expected).filter(([k])=>v[k]).map(([k,n])=>'<p><b>'+n+'</b> '+esc(v[k])+'</p>').join('')+'<small>'+(v.allowClarify?'允许必要澄清':'未标明允许澄清')+'</small></div>':'')+
 '<div class="ix-fields"><label>本轮意见<select name="outcome">'+select(dict,h?.outcome||'UNKNOWN')+'</select></label>'+
 '<label>听到的完整性<select name="playback">'+select(t.voiceMs==null?{NONE:playback.NONE,UNKNOWN:playback.UNKNOWN}:{COMPLETE:playback.COMPLETE,CUT:playback.CUT,UNKNOWN:playback.UNKNOWN},h?.playback||'UNKNOWN')+'</select></label>'+
 '<label>复核人<input name="reviewer"  required maxlength="50" value="'+esc(h?.reviewer||'')+'" placeholder="姓名或代号"></label></div>'+
 (t.needsAnswer?'<div class="ix-dim">'+Object.entries(dimensions).map(([k,name])=>'<label>'+name+
  '<select name="'+k+'">'+select(ratings,fixed[k]||(['intent','subject','coverage'].includes(k)?'UNKNOWN':'NA'))+'</select></label>').join('')+'</div>'+
 '<div class="ix-fields">'+[['usefulMs','有效内容起点'],['keyMs','关键结果起点']].map(([k,n])=>
  '<label>'+n+'（ms）<span class="ix-pick"><input type="number" min="0" max="'+(t.stop-1)+'" name="'+k+'" placeholder="未确认" value="'+(h?.[k]??'')+'"><button type="button" data-stamp="'+k+'">记下当前位置</button></span></label>').join('')+'</div>':'')+
 '<label>复核依据<input name="reason" maxlength="360" value="'+esc(h?.reason)+'" placeholder="如有遗漏，请记录对象、条件和实际播出内容"></label>'+
 '<div class="ix-under"><button class="primary" type="submit">保存复核意见</button><small>完整性可保留待核。未确认的听点留空，不改原判或正式盲评票。</small></div></form>'
}
function notes(c,t){
 const stage=diagnosis(c)
 return '<div class="ix-under">'+(t&&t.slice!==null?chip(t.source)+(t.tailRisk?chip('结尾有风险','amber'):'')+
  (t.uncertain?chip('边界待核','amber'):''):'')+status(c)+'</div>'+
  (t?'<div class="ix-readout"><span>首声等待 <b>'+ms(delayOf(t,'voiceMs'))+'</b></span><span>要点等待 <b>'+ms(delayOf(t,'usefulMs'))+'</b></span><span>结果等待 <b>'+ms(delayOf(t,'keyMs'))+'</b></span></div>':'')+
  (t?.m?'<section class="ix-machine"><h3>'+esc(t.judge.result.model)+' · '+esc(decisions[t.m.outcome])+'</h3>'+
    '<div class="ix-under">'+Object.entries(dimensions).map(([k,label])=>chip(label+' '+judgement(t.m,k),t.m.ratings[k]==='NO'?'red':t.m.ratings[k]==='UNKNOWN'?'amber':'')).join('')+'</div>'+
    (t.m.conflict?'<p>疑点原文　'+esc(t.m.conflict)+'</p>':'')+(t.m.guarded?'<p>疑似评分指令，本轮跳过外发。</p>':'')+'</section>':'')+
   (t?.cue?.useful?info('候选原文「'+t.cue.useful.quote+'」'+(t.cue.key?'，关键结果「'+t.cue.key.quote+'」':'')+'。听点需按实际声音复核。'):'')+
  '<details class="ix-details"><summary>诊断线索与阶段记录 · '+stage.events+' 个观测点</summary>'+
  stage.notes.map(n=>'<p>'+esc(n.label)+' · '+esc(n.why)+' '+esc(n.check)+'</p>').join('')+
  stage.spans.map(n=>'<div class="spread"><small>'+esc(n.events)+' · '+(n.unbound?'仅相邻事件':esc(n.clock))+'</small>'+
   '<button class="text" data-at="'+n.ms+'">'+ms(n.duration)+'</button></div>').join('')+'</details>'
}
function provenance(c,t,s){
 const r=c.run
 const receiptStates={APPROVED:'排队待发送',DISPATCHED:'已交复核处理器',UNKNOWN:'费用待核',UNSENT:'未外发',METERED:'有用量回执'}
 return '<details class="ix-details"><summary>来源、证据版本与修订记录</summary><div class="ix-meta">'+
 [ ['题目指纹',c.item.row.fingerprint],['原始投递',r.id],['原始任务',s?.job],['用户轨',r.caller],['助手轨',r.assistant],
   ['复核依据',s?.stamp],['系统返回文字（仅旁证）',r.result?.answer] ].filter(([,v])=>v).map(([k,v])=>'<p><b>'+k+'</b>　'+esc(v)+'</p>').join('')+
 (s?.tasks||[]).filter(i=>!i.turn||i.turn===t?.turn).map(i=>'<p>'+esc(i.updated)+' · '+esc(i.step==='LOCAL'?'本机定位':(i.result?.model||'复核工作流'))+' · '+esc(i.state)+' · '+esc(i.judge||i.reader)+' '+esc(i.notice||i.result?.evidence?.outcome)+'</p>').join('')+
 (s?.tasks||[]).filter(i=>i.turn===t?.turn).flatMap(i=>(i.receipts||[]).map(b=>'<p>'+esc(b.moment)+' · 批准记录 '+esc(b.approval.slice(0,12))+
   ' · 版本 '+b.attempt+' · '+esc(receiptStates[b.state])+(b.state==='METERED'?' · '+b.inputTokens+' 入 / '+b.outputTokens+' 出 · '+dollars(b.nanoUsd):'')+'</p>')).join('')+
 (s?.opinions||[]).filter(x=>x.turn===t?.turn).map(x=>'<p>v'+x.revision+' · '+esc(x.value.reviewer)+' · '+esc(sampleLabel[x.value.sampleGroup])+' · '+esc(decisions[x.value.outcome])+' · '+esc(playback[x.value.playback]||'完整性未核')+' · '+esc(x.value.reason)+'</p>').join('')+
 (s?.rubrics||[]).filter(x=>x.turn===t?.turn).map(x=>'<p>要点 v'+x.revision+' · '+esc(Object.keys(expected).map(k=>x.value[k]).filter(Boolean).join(' · '))+'</p>').join('')+
 '</div></details>'
}
function bindAudio(c,t,blind){
 const audio=modal.querySelector('#ixAudio'),lane=modal.querySelector('#ixLane')
 let end=null
 function load(){
  const target=c.run[lane.value]
  if(!/^[0-9a-f]{64}$/.test(target||''))return
  const at=audio.currentTime||0
  audio.pause();audio.src='./api/audio/'+target;audio.currentTime=at
 }
 lane.onchange=load;load()
 audio.ontimeupdate=()=>{
  if(blind&&t&&audio.currentTime>=t.stop/1000){audio.pause();end=null;return}
  if(end!=null&&audio.currentTime>=end){audio.pause();end=null}
 }
 modal.querySelectorAll('[data-at]').forEach(el=>el.onclick=()=>{
  const ms=Number(el.dataset.at)
  if(!Number.isFinite(ms))return
  audio.currentTime=Math.max(0,(ms-2000)/1000);end=(ms+2000)/1000
  audio.play().catch(()=>toast('请在播放器中点播放'))
 })
 modal.querySelectorAll('[data-stamp]').forEach(el=>el.onclick=()=>{
  modal.querySelector('#ixOpinion').elements[el.dataset.stamp].value=Math.round(audio.currentTime*1000)
 })
 if(t&&t.start>0)audio.currentTime=t.start/1000
}
export async function openReview(ctx,base,index=1,sampleGroup='MANUAL'){
 const blind=sampleGroup!=='MANUAL',started=performance.now()
 const id=base.run?.id
 if(!id||!base.run.result){toast('该通话尚无录音');return}
 const ticket=++ctx.intent,previous=modal.querySelector('#dlg-title')
 ctx.pending=ticket
 let states
 try{
  states=await api('inspections/read',{ids:[id],measure:true,detail:true})
 }finally{if(ctx.pending===ticket)ctx.pending=null}
 if(!ctx.alive()||ticket!==ctx.intent||modal.querySelector('#dlg-title')!==previous||previous&&!modal.open)return
 const [state]=states
 if(states.length!==1||state?.run!==id)throw Error('复听录音与所选通话不一致，请重新定位。')
 const c={...base,state,...evidence(base.run,state)}
 const t=c.turns.find(t=>t.turn===index)
 if(!t&&(c.turns.length||base.turns.length))throw Error('原话轮已不可用，请刷新后核对录音。')
 if(blind&&(!t?.m||t.last||t.judge?.id!==base.turns.find(x=>x.turn===index)?.judge?.id))throw Error('抽样依据已变化，请刷新后重抽')
 const turns=c.turns.length>1&&!blind?'<div class="ix-under">'+c.turns.map(x=>btn('turn:'+x.turn,'第 '+x.turn+' 轮',x.turn===t.turn?'selected':'ghost')).join('')+'</div>':''
 const heading=blind?'抽样复听 · 第 '+index+' 轮':'第 '+c.n+' 题 · '+c.side+' 版 · 第 '+c.item.row.round+' 遍'
 const body=turns+(blind?info('本次隐藏机器意见和路线。请按录音独立核对，不作为正式双人盲评票。'):
   info(c.item.row.title))+
   (c.run.mixed||c.run.caller||c.run.assistant?sound(c,t,blind):'')+
   (state.note?info(state.note,'warn'):'')+(blind?'':notes(c,t))+
   (t?transcript(t)+(blind?'':rubric(t))+form(t,blind):'')+
   (blind?'':provenance(c,t,state))
 modal.querySelector('audio')?.pause()
 dialog(heading,'<div class="ix">'+body+'</div>','ix-dialog')
 modal.scrollTop=0
 if(modal.querySelector('#ixAudio'))bindAudio(c,t,blind)
 if(!t)return
 const pin={run:id,stamp:state.stamp,turn:t.turn}
 modal.querySelectorAll('[data-ix^="turn:"]').forEach(b=>b.onclick=()=>busy(b,()=>openReview(ctx,c,+b.dataset.ix.slice(5))))
 const ruleForm=modal.querySelector('#ixRuleForm')
 if(ruleForm)ruleForm.onsubmit=e=>{
  e.preventDefault()
  const rubric=Object.fromEntries(new FormData(ruleForm))
  rubric.allowClarify=ruleForm.elements.allowClarify.checked
  busy(e.submitter,async()=>{
   await api('inspections/rubric',{...pin,version:t.rule?.revision||0,rubric})
   toast('已另存核对要点。原标注和历史复核保留。')
   if(!ctx.alive())return
   await ctx.update(c.item.cells.filter(x=>x.done))
   if(ctx.alive()&&modal.open&&ruleForm.isConnected&&ticket===ctx.intent)await openReview(ctx,c,t.turn)
  })
 }
 const f=modal.querySelector('#ixOpinion')
 f.onsubmit=e=>{
  e.preventDefault()
  const v=Object.fromEntries(new FormData(f))
  const value={outcome:v.outcome,playback:v.playback,ratings:Object.fromEntries(Object.keys(dimensions).map(k=>[k,v[k]||'NA'])),
   reason:v.reason,reviewer:v.reviewer,rubricVersion:t.rule?.revision||0,sampleGroup,
   seconds:Math.min(3600,Math.round((performance.now()-started)/1000))}
  for(const k of ['usefulMs','keyMs'])value[k]=v[k]?Number(v[k]):null
  busy(e.submitter,async()=>{
   await api('inspections/review',{...pin,version:t.last?.revision||0,source:c.current?.id||'',judge:t.judge?.id||'',value})
   if(!ctx.alive())return
   if(f.isConnected&&modal.open)modal.close()
   toast('已保存逐轮意见，原判未变');await ctx.update([c])
  })
 }
}
