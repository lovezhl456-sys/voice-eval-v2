import {esc,chip} from '../../ui.js'
import {playback,decisions,activity,delayOf,validOutcome} from './data.js'
import {summary,metric,ratio,btn,ms,info,callBtn,dollars} from './format.js'
export function analysisCost(v){
 const paid=new Map(v.calls.flatMap(c=>c.tasks.filter(t=>t.step==='JUDGE').map(t=>[t.id,t])))
 const bills=[...paid.values()].flatMap(t=>t.receipts?.length?t.receipts:t.result?[{state:t.result.evidence.guarded?'UNSENT':'METERED',nanoUsd:t.result.nanoUsd}]:
   ['FAILED','PAUSED','INTERRUPTED'].includes(t.state)?[{state:'UNKNOWN'}]:[])
 const known=bills.filter(r=>r.state==='METERED'),unknown=bills.filter(r=>r.state==='UNKNOWN')
 return {jobs:paid.size,known:known.length,unknown:unknown.length,spent:known.reduce((n,t)=>n+t.nanoUsd,0)}
}
export function taskState(v){
 const active=v.calls.flatMap(activity),cost=analysisCost(v)
 const failed=v.calls.filter(c=>c.risks.has('error'))
 const running=active.length?'正在处理或排队 '+active.length+' 项，下次只补缺失部分。':''
 return '<div class="ix-under">'+(active.length?chip(running,'blue')+btn('pause','暂停本批分析'):'')+
    (failed.length?btn('step:failed',failed.length+' 通分析未完成','danger'):'')+
    '<small>复核回执 '+cost.known+' 份 · '+dollars(cost.spent)+(cost.unknown?' · '+cost.unknown+' 项费用待核':'')+' · 语音服务每日共享 $50</small></div>'
}
export function voice(v,m,filter){
 const steps=[['','全部'],['cue','有要点候选'],['missing','缺少要点'],['risk','结尾风险'],['review','内容待核'],['failed','分析未完成']]
 const visible=v.turns.filter(t=>!filter||filter==='cue'&&t.needsAnswer&&t.usefulMs!=null&&!t.h||filter==='missing'&&t.usefulMs==null&&t.needsAnswer||
    filter==='risk'&&t.tailRisk||filter==='review'&&t.needsAnswer&&(!t.h||t.h.outcome==='UNKNOWN')||filter==='failed'&&t.call.risks.has('error'))
 const missing=v.calls.filter(c=>c.done&&!c.quality)
 return '<section class="panel ix-box">'+summary('实播完整性','原声与实收双轨先核对，再逐轮检查有声区间和等待时长。',(v.job.paired?btn('behavior','行为待核 · 双侧复听','secondary','ear'):'')+btn('local','本机分析','primary','wave')+btn('judge','Astra 复核','secondary','check'))+
 '<div class="ix-grid">'+metric(m.verifiable,'已核对双轨')+metric(m.tail,'结尾待核','触及上限或末音靠近录音边缘','amber')+metric(m.gap,'播报内长空白')+metric(m.level,'低音量或削波')+'</div>'+
 '<div class="ix-under">'+ratio(m.text,'只有文字 '+m.text.count)+ratio(m.sound,'只有声音 '+m.sound.count)+ratio(m.boundary,'末音待核 '+m.boundary.count)+ratio(m.local,'已做本机分析 '+m.local.display)+'</div>'+
  info('本机分析只读取已存双轨，不重新发起通话。模型复核仅在确认后发送所选轮次及必要上文的转写。未使用的原题参考、其他通话和音频不发送。')+
  (missing.length?info('另有 '+missing.length+' 通已完成但没有可核对的双轨。请查看逐通依据。','warn'):'')+taskState(v)+'</section>'+
  '<section class="panel ix-box">'+summary('从末音到听到答案','空白表示没有可靠听点。模型和本机候选不计入人工确认的延迟。')+
   '<div class="ix-table"><table><thead><tr><th>听点</th>'+v.sides.map(a=>'<th>'+a[0].side+' · P50</th><th>'+a[0].side+' · P95</th><th>纳入轮数</th>').join('')+'</tr></thead><tbody>'+
   [['voiceMs','实际首声'],['usefulMs','首个有效内容'],['keyMs','关键结果'],['autousefulMs','要点候选 · 未确认'],['autokeyMs','结果候选 · 未确认']].map(([field,title])=>'<tr><td>'+title+'</td>'+v.sides.map(a=>{
    const k=a[0].side,p=m[field+'50'+k],u=m[field+'95'+k]
    return '<td>'+ratio(p)+'</td><td>'+ratio(u)+'</td><td>'+ratio(u,String(u.count))+'</td>'
   }).join('')+'</tr>').join('')+'</tbody></table></div>'+
   '<div class="ix-under">'+ratio(m.proposals,'要点候选 '+m.proposals.count)+ratio(m.results,'结果候选 '+m.results.count)+ratio(m.models,'模型复核 '+m.models.count)+
    ratio(m.disagree,'人机分歧 '+m.disagree.count)+ratio(m.completeConfirmed,'核实播完 '+m.completeConfirmed.count)+ratio(m.cutConfirmed,'确认截尾 '+m.cutConfirmed.count)+'</div>'+
   '<div class="ix-under">需答话轮　'+['checked','judged','accepted','uncertain'].map(key=>ratio(m[key],m[key].title+' '+m[key].display)).join('')+'</div>'+
   info('人工标为待核的轮次同时计入已有意见和仍待复核。每轮按当前要点修订核对。')+'</section>'+
  '<section class="panel ix-box">'+summary('逐轮核对','点击任一行的复听，逐词定位、核对预期并保存人工意见。',btn('metric:all','所有通话','text','arrow'))+
  '<div class="ix-under">'+steps.map(([k,t])=>btn('step:'+k,t,k===filter?'selected':'ghost')).join('')+'</div>'+
  '<div class="ix-table"><table><thead><tr><th>题次 / 版本</th><th>首声</th><th>首个有效内容</th><th>关键结果</th><th>模型候选</th><th>人工意见</th><th>核对</th></tr></thead><tbody>'+
   visible.map(t=>{
    const model=t.m?.guarded?'受限，不计入':t.m?decisions[t.m.outcome]:'—'
    const label=t.h?decisions[t.h.outcome]:t.last?'要点已改，需复核':t.needsAnswer?'暂无意见':'无实答要求'
    const tone=validOutcome(t.h?.outcome)?'green':t.h?.outcome==='UNKNOWN'?'amber':''
    const col=k=>ms(delayOf(t,k))
    return '<tr data-row-key="'+esc(t.call.run.id+'-'+t.turn)+'"><td><b>第 '+t.call.n+' 题 · '+t.call.side+'</b><small>第 '+t.call.item.row.round+' 遍 · 第 '+t.turn+' 轮</small></td><td>'+
     (t.voiceMs!=null&&t.endMs!=null&&t.voiceMs<t.endMs?'提前 '+ms(t.endMs-t.voiceMs):col('voiceMs'))+'</td><td>'+col('usefulMs')+'<small>'+esc(t.h?'':t.cue?.useful?.quote)+'</small></td><td>'+
      col('keyMs')+'<small>'+esc(t.h?'':t.cue?.key?.quote)+'</small></td><td>'+esc(model)+
     '<small>听点来源 · '+esc(t.source)+'</small></td><td>'+chip(label,tone)+'<small>要点 v'+(t.rule?.revision||0)+
     (t.human?' · 意见 v'+t.human.revision:'')+(t.h?.playback?' · '+playback[t.h.playback]:t.tailRisk?' · 结尾待核':'')+'</small></td><td>'+callBtn(t.call,'复听',t.turn)+'</td></tr>'
   }).join('')+'</tbody></table></div>'+
   (!visible.length&&filter?info('“'+(steps.find(([k])=>k===filter)?.[1]||'所选条件')+'”没有匹配话轮。')+btn('step:','清除筛选','ghost'):
     !v.turns.length?info('没有已核实的双轨，仍可从全部通话中复听。'):'')+'</section>'
}
