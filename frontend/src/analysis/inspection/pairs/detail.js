import {chip,esc,link} from '../../../ui.js'
import {groups,decisions,playback} from '../data.js'
import {status,ids,timeLink} from '../format.js'
import {source} from '../provenance/ledger.js'
import {requirements,rubric,form} from '../feedback/forms.js'
import {confirmed,currentOpinion,reasons} from './eligibility.js'
import {scopeLine,stateOf,linked,button} from './queue.js'
import {player} from './player.js'

function tab(s,{c,binding,valid,turns},turn){
 const t=c.turns.find(t=>t.turn===turn)
 const marked=confirmed(c,t)
 const draft=s.edits.has('mark:'+c.k+':'+turn)
 return `<button type="button" data-pair="side:${c.k}" aria-pressed="${s.side===c.k}" ${marked?'data-reviewed="'+c.k+'"':''}>
 <span><b>${c.side} 侧</b> ${status(c)} ${esc(source(c))}${binding?' · 原 '+binding.slot+' '+ids(binding.job):''}</span>
 <small>${esc(s.ctx.view.job.names[c.run?.target]||'版本待核')}</small>
 <span>${draft?'有未保存内容':marked?'人工 v'+t.last.revision+' · '+esc(decisions[t.last.value.outcome]):!c.done?'执行未完成':t?.last&&!currentOpinion(c,t)?'旧版意见待重核':t?.h?'人工意见待核':'未确认'}${turns.length?' · '+valid.length+'/'+turns.length+' 轮':''}</span></button>`
}
function common(row,c,t){
 const x=row.source
 const selected=t?.rule||row.sides.flatMap(s=>s.c.turns).find(u=>u.turn===t?.turn&&u.rule)?.rule
 const ready=x?.state==='CURRENT'&&t?.turn===1&&t?.needsAnswer
 const approved=!!(x?.approved&&selected&&x.rubric===selected.revision)
 return `<div class="pr-rule"><div class="pr-bar"><div>${chip(selected?'人工要点 v'+selected.revision+(approved?' · 语义核准':' · 人工核对'):'要点待核',selected?'green':'amber')}
  ${esc(linked(x))} ${x?.warning?chip('用户选区提示','amber'):''} ${x?.gap?chip('语义证据缺项','amber'):''}</div>
  ${ready?button('semantic','听原选区 · 去核准要点','secondary'):''}</div>
  ${selected?requirements(selected.value):
   '<p class="pr-note">'+(t?.needsAnswer?'先听用户原声，按原题建立要点。候选不算人工确认。':'本轮不要求填写实答要点。')+'</p>'}
  ${row.item.group==='WAIT'?'<p class="pr-note">等待后接话 · 请听完续说，以最终要求为准。</p>':''}
  ${x?.warning?'<p class="pr-warn">提示来自用户录音选区，请复听原话。助手是否播完另行判断。</p>':''}
  ${c.state?.eligible&&t?.needsAnswer?rubric(t,true):''}</div>`
}
function origin(s,c,binding,t){
 return `<details class="pr-origin"><summary>原始投递与版本 · ${esc(ids(c.run?.id))}</summary>
  <p>第 ${c.n} 题 · 第 ${c.item.row.round} 遍 · 第 ${s.turn} 轮 · 本次 ${c.side} 侧</p>
  <p>版本 ${esc(s.ctx.view.job.names?.[c.run?.target])}</p><p>原批次 ${esc(binding?.job||'缺失')} · 原列 ${esc(binding?.slot||'缺失')}</p>
  <p>投递 ${esc(c.run?.id||'无')} · 版本 ${esc(c.run?.target||'无')}</p>
  <p>题目指纹 ${esc(c.item.row.fingerprint)} · 证据 ${esc(c.state?.stamp||'待核')}</p>
  ${c.run?.result?timeLink(c,t?.voiceMs,s.turn,'原时序')+link('calls/'+c.run.id+'/1','原通话','ear','text'):''}
  ${c.run?.result?.error?'<p>执行记录　'+esc(c.run.result.error)+'</p>':''}
  ${c.state?.eligible?button('history','读回要点与历史意见'):''}<div data-versions></div></details>`
}
function instructions(row){
 if(row.reason==='timing')return '原判需复核，请先查本题时序。补充内容意见不会解除时序疑问。'
 if(row.reason==='failed')return '执行失败，请核对原投递和异常诊断。不能由执行失败推断内容退步。'
 if(row.blocked)return row.blocked+'。本题无法确认成对内容，现有证据仍可复查。'
 if(row.stale)return '要点或定位依据已更新。历史意见保留，需要根据新依据逐侧复核。'
 return ''
}
function review(s,row,c,t){
 if(!t||!c.done||!c.state?.eligible)return `<p class="pr-alert">${esc(c.state?.note||'无可对应的需答轮或完整双轨，本侧不能填写意见。')}</p>`
 const other=row.sides.find(v=>v.c.k!==c.k)
 const actions=`<div class="pr-actions"><button value="save" type="submit">保存本侧</button>
 ${other?`<button value="other" type="submit" class="${c.k==='a'?'primary':''}">保存并核对 ${other.c.side} 侧</button>`:''}
 <button type="submit" value="next" class="${c.k==='b'?'primary':''}">${s.n===s.order.at(-1)?'保存并看进度':'保存并到下一题'}</button></div>`
 const latest=currentOpinion(c,t)?t.last.value:null
 const needs=!!t.needsAnswer
 const pending=latest&&!confirmed(c,t)
 return `<div class="pr-bar"><h3>${c.side} 侧意见</h3>${latest?chip('人工 v'+t.last.revision+' · '+decisions[latest.outcome]+' · '+(playback[latest.playback]||'完整性待核'),pending?'amber':'green'):chip(t.last?'仅有旧版意见 · 见历史':'尚未保存')}</div>
 <p class="pr-note">${!needs?'无实答要求，仅核对等待或实播。':!t.rule?'可留单侧意见。核准同一版要点后才能计入双侧明确。':'依据要点 v'+t.rule.revision+'。选待核时可记录原因，完整性另判。'}</p>
 <div id="pairConflict"></div>${form({...t,h:latest},false,actions)}`
}
export function detail(s){
 const row=s.rows.get(s.n),i=s.order.indexOf(s.n),p=row.item
 const {c,binding}=row.sides.find(x=>x.c.k===s.side)
 const t=c.turns.find(v=>v.turn===s.turn)
 const turns=Math.max(1,...row.sides.map(x=>Math.max(x.c.turns.length,x.binding?.turns||0)))
 const note=instructions(row)
 return `<div class="pr-bar pr-nav"><div><small>${scopeLine(s)} · ${i+1} / ${s.order.length}</small>
  <h3 tabindex="-1" id="prTitle">第 ${p.n} 题 · 第 ${p.row.round} 遍 · 第 ${s.turn} 轮　${esc(groups[p.group])} · <span class="pr-label">${esc(p.row.title)}</span></h3></div>
  <div class="buttons">${button('prev','上一题','',!i)}${button('skip',i+1===s.order.length?'跳过并看进度':'跳过')}
  ${button('list','清单与进度')}${button('back','返回原报告','ghost')}</div></div>
 <div class="pr-bar pr-current"><div>${chip(p.row.change==='FIXED'?'原判修复':reasons[row.reason])} 行为 ${esc(p.behavior||'不可判')} · ${esc(stateOf(row))}
  ${note?' · '+esc(note):''}</div>
  ${turns>1?'<label>话轮<select id="pairTurn">'+Array.from({length:turns},(_,i)=>'<option value="'+(i+1)+'" '+(s.turn===i+1?'selected':'')+'>第 '+(i+1)+' 轮</option>').join('')+'</select></label>':''}</div>
 ${common(row,c,t)}
 <div class="pr-columns"><section class="pr-sound">
  <div class="pr-switch">${row.sides.map(x=>tab(s,x,s.turn)).join('')}</div>
  ${player(c,t)}${origin(s,c,binding,t)}
 </section><section class="pr-opinion">${review(s,row,c,t)}</section></div>`
}
