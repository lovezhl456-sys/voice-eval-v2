import {api,dialog,modal,busy,esc,link,toast,chip} from '../../ui.js'
import {dimensions,decisions,ratings,evidence,delayOf,playback} from './data.js'
import {btn,info,ms,secs,pointLabel,status,option,timeLink,dollars} from './format.js'
import {recording,bindMarks} from './feedback/recording.js'
import {expected,form,rubric,decision,readRule} from './feedback/forms.js'
import {diagnosis} from './diagnosis.js'

const judgement=(v,k)=>!v?'—':ratings[v.ratings[k]]||'—'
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
 const player=recording(audio,lane,c.run,()=>toast('请在播放器中点播放'),blind&&t?t.stop:Infinity)
 modal.querySelectorAll('[data-at]').forEach(el=>el.onclick=()=>player.around(Number(el.dataset.at),0,blind&&t?t.stop:Infinity))
 bindMarks(modal,audio,modal.querySelector('#ixOpinion'))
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
  const rubric=readRule(ruleForm)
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
  const value=decision(f,t,sampleGroup,started)
  busy(e.submitter,async()=>{
   await api('inspections/review',{...pin,version:t.last?.revision||0,source:c.current?.id||'',judge:t.judge?.id||'',value})
   if(!ctx.alive())return
   if(f.isConnected&&modal.open)modal.close()
   toast('已保存逐轮意见，原判未变');await ctx.update([c])
  })
 }
}
