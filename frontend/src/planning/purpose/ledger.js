import {sampleIndex} from '../catalog.js'
import {esc,link,outcomes,statuses} from '../../ui.js'
import {groups} from '../../analysis/inspection/data.js'
import {stateNames,windowAt} from './evaluate.js'
import {money,short,version,upper,range,ratio,ledgerText,deliveryText,crossBatchText,sameBatchText} from './summary.js'

const trace=c=>c?.audio&&c.run?link('trace/'+c.run+'/1','听原声','ear','text'):'无可听原声'
const origin=c=>c?.run?`<small>原 ${esc(c.slot)} · 批次 ${esc(short(c.source))} · 投递 ${esc(short(c.run))}</small>`:''
const pill=(name,n)=>'<span class="chip">'+name+' '+n+'</span>'
const verdict=c=>outcomes[c?.verdict]||statuses[c?.status]||'无原判'
export const table=(headers,rows)=>`<div class="purpose-scroll"><table><thead><tr>${headers.map(s=>'<th>'+s+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
const oldNumber=r=>'第 '+r.number+' 题 · 第 '+r.round+' 遍'
const summary=(key,title,body)=>`<details class="purpose-details" data-detail="${key}"><summary>${esc(title)}</summary>${body}</details>`

export function windowMarkup(v,n){
 const total=v.facts.total
 return `<section class="purpose-window">
  <div class="spread"><h3>按新发顺序看覆盖</h3>
   <label class="purpose-limit">前 <input id="planCutoff" type="number" min="0" max="${total}" step="1" value="${n}"> / ${total} 通</label>
  </div>
  <input type="range" aria-label="前 N 通观察范围" id="planSlider" min="0" max="${total}" value="${n}">
  <div id="planRows" aria-live="polite">${windowRows(v,n)}</div>
  <div class="buttons"><button type="button" class="text" data-cut="0">从零看</button>
  ${[...new Set([v.checked.positions[0],v.checked.positions.at(-1)].filter(Boolean))].map((x,i)=>
   `<button type="button" class="text" data-cut="${x}">${i?'最后一道':'第一道'} · 第 ${x} 通</button>`).join('')}
  <button type="button" class="text" data-cut="${total}">看全批</button>
  ${v.goal.anchor?'<button type="button" class="text" data-goal="progress">代入来源任务已新发通数</button>':''}</div>
  <p id="sourceProgress" class="small" role="status"></p>
  <small>只改变观察窗口。引用不占序位，前 N 通不设置停测点。计划覆盖、新采成功、可判、转按时分开核对。</small></section>`
}
export function windowRows(v,n){
 const counts=windowAt(v,n)
 return v.lanes.map((l,i)=>{
  if(!l.issues)return ''
  const prefix=counts[i],total=v.facts.total
  const points=l.positions.map(x=>`<i class="${x<=n?'reached':''}" style="left:${(x-.5)*100/total}%" title="第 ${x} 通"></i>`).join('')
  const name='原 '+l.original+' → '+(l.slot||'未选')
  return `<div class="purpose-track ${l===v.checked?'is-checked':''}" data-lane="${l.original}">
   <div><b>${esc(name)}</b><small>窗口内新发 ${prefix.fresh} 题次</small></div>
   <div><div class="purpose-rail" aria-hidden="true"><span style="width:${100*n/total}%"></span>${points}</div>
    <small>原抢答位置　${l.positions.length?l.positions.join('、'):'—'}　·　${range(l)}</small></div>
   <div><b>${ratio(l,prefix.covered)}</b><small>全批 ${ratio(l)}</small></div>
  </div>`
 }).join('')
}

function evidenceTable(rows){
 return table(['原题次','原判与来源','本次安排','依据与限制','核查'],rows.map(r=>`<tr>
  <td>${oldNumber(r)}<small>${esc(groups[r.group]||'类别待核')}</small></td>
  <td>${esc(verdict(r.old))}${origin(r.old)}</td>
  <td>${stateNames[r.state]}${r.position?' · 第 '+r.position+' 通':''}</td>
  <td>${esc(r.reasons.join('、')||'旧侧可判，新侧待执行')}</td><td>${trace(r.old)}</td></tr>`))
}
function behaviorTable(rows){
 const original={FIXED:'修复',REGRESSED:'退步',STABLE:'保持',BOTH:'仍需改进',UNKNOWN:'待核',NONE:'无结论'}
 return table(['历史题次','原判变化','两路行为','具体原因','核对原声'],rows.map(r=>`<tr>
  <td>${oldNumber(r)}</td><td>${esc(original[r.change]||'待核')}</td><td>${esc(r.behavior||'待核')}</td>
  <td>${esc(r.reason||'旧报告缺少行为证据')}</td><td>A ${trace(r.a)} · ${esc(r.b?.slot)} ${trace(r.b)}</td></tr>`))
}
export function historical(v){
 const {checked:l,reference:r,sets}=v
 if(!l.issues)return ''
 const issues=l.issues.length?summary('issues','原 '+l.original+' 版抢答 · '+l.issues.length+' 个题次',
   '<div class="buttons">'+Object.entries(stateNames).map(([key,label])=>pill(label,l.issues.filter(x=>x.state===key).length)).join('')+
   '</div><div data-lazy="issues"></div>'):'<p>原受检侧没有抢答，覆盖和抢答修复率不适用。</p>'
 const line=sets.missing.map(x=>'第 '+x.number+' 题（'+(groups[x.group]||'类别待核')+'）')
 const gaps=summary('gaps','时序上限 '+upper(l)+' · 查看 '+l.gaps.length+' 个缺口',
   '<p>假设新采全部有效，只计旧侧时序可判且本次能匹配的新发题次。多种原因按题次去重，复听不会自动改写原判。</p><div data-lazy="gaps"></div>')
 const behavior=r.paired?summary('behavior','历史行为共同可判 '+v.behavior.length+'/'+r.rows.length+' · 查看 '+v.pending.length+' 个待核题次',
  '<p>共同可判题号　'+(v.behavior.map(x=>x.number).join('、')||'无')+'。这是原报告的两路行为判定，不能预测新回答是否正确。先复听原声，补核判据、有效内容和实播结尾。</p><div data-lazy="behavior"></div>'):''
 return `<section class="purpose-evidence"><h3>历史证据与限制</h3>
  ${l.issues.length?`<p class="purpose-controls"><span>当前已安排 ${v.controls.length} 道同类正常对照${v.controlGaps.length?`，还缺 ${v.controlGaps.length} 道`:'，已配齐'}。</span>
   <span>原参照可选 ${sets.controls.length} 道${sets.missing.length?`，全部选入后仍缺 ${sets.missing.length} 道`:'，可配齐'}。${line.length?'缺口在'+esc(line.join('、'))+'。':''}</span></p>
   <small>按原问题顺序一对一分配。正常只指时序，回答内容需另核。</small>`:''}
  ${issues}${gaps}${behavior}
  <p class="small">整体修复率　—　${esc(v.blocks.join('。')||'新采结果尚未产生，执行后按原报告核对')}。</p>
  </section>`
}

function matchTable(v){
 const x=v.across
 const row=(state,label,r,call)=>{
  const old=r?oldNumber(r)+origin(r.old):'—'
  const current=call?'第 '+(call.sampleIndex+1)+' 题 · 第 '+call.round+' 遍<small>'+
   (call.reuse?'引用原投递':'计划新发 · 第 '+call.position+' 通')+'</small>':'—'
  const reason=state==='matched'?'同题、同遍、指纹与输入一致':
   state==='current'?'原批没有可对应的题次':r?.reasons[0]||'缺少核对依据'
  return `<tr data-status="${state}"><td>${old}</td><td>${current}</td>
   <td><b>${label}</b><small>${esc(reason)}</small></td>
   <td>${esc(short(r?.old?.input||call?.input))}</td><td>${r?trace(r.old):'—'}</td></tr>`
 }
 const rows=[
  ...x.matches.map(r=>row('matched','已匹配',r,r.entry)),
  ...x.pending.map(r=>row('unknown','待核对',r,r.entry)),
  ...x.unverified.map(c=>row('unknown','待核对',null,c)),
  ...x.removed.map(r=>row('prior','仅原批',r,null)),
  ...x.added.map(c=>row('current','仅本次',null,c))]
 return table(['原 '+v.checked.original+' 报告题次','本次 '+(v.checked.slot||'待选')+' 题次','跨批匹配','输入摘要末 6 位','核对'],rows)
}
export function pairSummary(v){
 const labels=v.lanes.map(l=>{
  const old=l.historical?'原 '+l.original+' · '+version(l.historical)+' → ':''
  const inputs=l.distinct==null?'独立输入待核对':l.distinct+' 个独立输入'
  const details=l.delivery?inputs+' · '+l.calls.length+' 题次 · '+deliveryText(l.delivery):'未选对应版本'
  return `<div><b class="purpose-role">${esc(old+(l.slot||'待选')+' · '+version(l.target))}</b>
   <small>${esc(details)}${l.changed==null?'':l.changed?' · 版本已换':' · 同版'}</small></div>`
 }).join('')
 const across=v.across?summary('matches','核对'+crossBatchText(v),
  '<p>按用例、指纹、原遍次和实际输入匹配。引用可以匹配，但不算新采。独立输入分别去重后取交集，时序与回答另核。</p>'+
  '<div class="buttons">'+(v.across.matched==null?pill('身份待核对',v.across.pending.length+v.across.unverified.length):
    pill('匹配',v.across.matched)+pill('仅原批',v.across.priorOnly)+
    pill('仅本次',v.across.currentOnly))+
  '</div><div data-lazy="matches"></div>'):''
 const different=v.within.different
 const within=different.length?summary('different',sameBatchText(v)+' · 查看 '+different.length+' 个未配对题次',
   '<div data-lazy="different"></div>'):''
 return `<div class="purpose-pair">${labels}</div>${across}${within}`
}

export function duplicates(v){
 const repeated=v.plan.columns.filter(c=>c.duplicates.length)
 if(!repeated.length)return ''
 return summary('duplicates','查看相同输入的题目 · '+repeated.map(c=>c.slot+' 版 '+c.duplicates.length+' 组').join('、'),
  '<p>按实际送入的录音、间隔、指令和编码去重。不同题号仍保留原题次。重复遍数不计为新输入。</p><div data-lazy="duplicates"></div>')
}
function duplicateTable(v){
 const catalog=sampleIndex()
 const rows=v.plan.columns.flatMap(c=>c.duplicates.map(({input,indices})=>{
  const numbers=indices.map(i=>i+1)
  const originals=indices.map(i=>catalog.get(v.facts.samples[i])?.originalNo||'—')
  return `<tr><td>${c.slot} 版</td><td>${numbers.join('、')}</td><td>${originals.join('、')}</td>
   <td><small>${esc(input)}</small></td></tr>`
 }))
 return table(['参评列','当前题号','固定基准题号','共同实际输入摘要'],rows)
}
export function delivery(v){
 const p=v.facts
 return summary('steps',ledgerText(v),
  `<p>${v.plan.columns.map(c=>c.slot+' 版引用 '+(c.calls.length-c.fresh.length)+' 通，新发 '+c.fresh.length+' 通'+(c.fresh.length?' × '+money(c.unit):'')).join('。')}。实付待回执。重复和补跑不增加独立输入。</p>
   ${v.lanes.map(l=>[l.historical&&'原 '+l.original+' · '+version(l.historical,true)+' · '+l.historical,
    l.target&&'本次 '+l.slot+' · '+version(l.target,true)+' · '+l.target].filter(Boolean).map(t=>'<div class="purpose-id">'+esc(t)+'</div>').join('')).join('')}
   <p class="small">${esc(p.mode)} · ${esc(p.rules)} · 线路摘要 ${esc(short(p.routeHash))}。题号按当前题单，序位只计新发。</p>
   <div data-lazy="steps"></div>`)
}
function stepTable(v){
 const list=v.plan.columns.flatMap(c=>c.calls).sort((a,b)=>a.index-b.index||a.slot.localeCompare(b.slot))
 return table(['序位','当前题次','计划列与目标','原始投递','实际输入摘要'],list.map(x=>{
  const r=x.origin
  return `<tr><td>${x.reuse?'引用':'第 '+x.position+' 通'}</td>
   <td>第 ${x.sampleIndex+1} 题 · 第 ${x.round} 遍<small>指纹 ${esc(short(x.fingerprint))}</small></td>
   <td>${esc(x.slot+' · '+version(x.target))}</td>
   <td>${r?`原 ${esc(r.slot)} · ${esc(short(r.job))}${link('trace/'+r.run+'/1','核对投递','wave','text')}<small>${esc(r.run)}</small>`:'新任务'}</td>
   <td>${esc(short(x.input))}</td></tr>`
 }))
}
export function loadTable(node,v){
 if(node.childElementCount)return
 const build={matches:()=>matchTable(v),duplicates:()=>duplicateTable(v),steps:()=>stepTable(v),issues:()=>evidenceTable(v.checked.issues),gaps:()=>evidenceTable(v.checked.gaps),
  behavior:()=>behaviorTable(v.pending),different:()=>table(['当前题次','缺口'],v.within.different.map(x=>
   `<tr><td>第 ${x.sampleIndex+1} 题 · 第 ${x.round} 遍</td><td>另一列缺少此题次或实际指令、编码不同</td></tr>`))}
 node.innerHTML=build[node.dataset.lazy]()
}
