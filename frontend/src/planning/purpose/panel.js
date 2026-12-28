import {app,esc,link,options,button,chip} from '../../ui.js'
import {defaults,fields,hearingModes,scopes,thresholds} from '../../shared/gates.js'
import {backTo} from '../../analysis/inspection/provenance/navigation.js'
import {purposes} from './data.js'
import {headline,short,goalSlot,lockNote} from './summary.js'
import {pairSummary,windowMarkup,historical,delivery,duplicates} from './ledger.js'

const select=(label,key,list,value)=>`<label>${label}<select id="purpose-${key}" data-setting="${key}">${options(list,value)}</select></label>`
const letters=n=>Object.fromEntries(Array.from({length:Math.max(1,n-1)},(_,i)=>String.fromCharCode(66+i)).map(k=>[k,k+' 版']))
const descriptions={verify:'看原问题排到哪一通，先查旧证据的缺口。',compare:'用同一份输入核对版本差异，分开看同批与跨批。',formal:'核对完整基准与验收条件，结论留到实际报告。'}
const suffix=item=>(item.moment||'').slice(0,10)+' · '+item.title+' · '+short(item.id)
export function picker(goal,plan,catalog){
 const g=goal
 const tabs=Object.keys(purposes).map(k=>`<button type="button" data-kind="${k}" aria-pressed="${g.kind===k}">${purposes[k]}</button>`).join('')
 let controls=''
 const versions=plan.targets.length+(plan.basis?1:0)
 if(g.kind!=='formal'){
  const selected=catalog?.batches.find(x=>x.id===g.reference)
  const reports=Object.fromEntries((catalog?.batches||[]).map(x=>[x.id,suffix(x)]))
  if(g.reference&&!selected)reports[g.reference]='原批次 · '+short(g.reference)
  const placeholder=g.kind==='verify'?'选择历史参照':'只看同批 A 和候选'
  const slots=selected?.basis?2:selected?.targets.length||2
  const peers=letters(versions)
  if(!peers[g.versus])peers[g.versus]=g.versus+' 版（待选）'
  const prior=letters(slots)
  if(!prior[g.candidate])prior[g.candidate]=g.candidate+' 版'
  controls=`<div class="purpose-fields">
   ${app.admin?select('历史参照','reference',{'':placeholder,...reports},g.reference||''):button('unlock','验证管理权限后选择历史报告','gear')+(g.reference?'<button type="button" data-goal="unlink">移除分析参照</button>':'')}
   ${g.reference&&(slots>2||g.candidate!=='B')?select('原报告候选列','candidate',prior,g.candidate):''}
   ${g.reference&&slots>1?select('原受检侧','side',{a:'A 版',b:g.candidate+' 版'},g.side):''}
   ${versions>2||g.versus!=='B'?select('本次候选列','versus',peers,g.versus):''}
   ${g.reference&&slots>1?select('历史列 → 本次列','reverse',{'0':'A → A，'+g.candidate+' → '+g.versus,'1':'A → '+g.versus+'，'+g.candidate+' → A'},g.reverse?'1':'0'):''}
   </div>${catalog?.truncated?'<p class="warn">批次目录已截断，未列出的历史请从原报告进入。</p>':''}`
 }
 return `<div class="spread"><div class="purpose-tabs" role="group" aria-label="评测目的">${tabs}</div>
  <div class="buttons"><button type="button" class="text" data-goal="refresh">重新核对</button>
   <button type="button" class="text" data-goal="collapse">收起，继续选版本</button></div></div>
 <p class="small">${descriptions[g.kind]} 这里不会探测系统或执行通话。</p>${controls}`
}
function source({goal:g,reference:r}){
 if(!r)return ''
 const status=r.truncated?'历史截断，首轮待核':r.firstPass?'首次齐全汇总':g.first?'原首轮关系已变化，请核对':'手选参照或同版补测'
 const side=goalSlot(g)
 const home=g.anchor&&g.anchor!==g.reference&&g.originReference===g.reference&&g.originCandidate===g.candidate
 const address=backTo({job:home?g.anchor:r.id,candidate:r.candidate,baseline:home?r.id:'',slot:side})
 return `<div class="purpose-source">${chip(status,r.firstPass?'green':'amber')}
 <span>${g.anchor?'来源 '+esc(short(g.anchor))+' · ':''}参照 ${esc(short(r.id))} · ${r.paired?'A 对 '+esc(r.candidate):'单列'} · 检查 ${esc(side)} 版</span>
 ${link(address,home?'返回原错题':'核对原报告','back','text')}
 ${link('insight/'+r.id+'/'+r.candidate+'?tab=records&metric=unknown&state=hit','查历史行为待核','arrow','text')}</div>`
}

function gateForm(gate){
 return `<details class="purpose-details" id="purposeGate"><summary>核对或调整验收门槛 · ${esc(scopes[gate.assessment])} · 至少 ${gate.minInputs} 个独立输入</summary>
 <form id="gateTrial"><div class="purpose-gates">
 <label>验收范围<select name="assessment">${options(scopes,gate.assessment)}</select></label>
 <label>听评规则<select name="hearingPolicy">${options(hearingModes,gate.hearingPolicy)}</select></label>
 ${fields(gate)}</div>
 <p class="small">门槛沿用「多路同题与验收」。在这里修改仅用于本次核对，不能替代完整基准或支付授权。</p>
 <div class="buttons"><button type="submit" class="secondary">按这些门槛核对</button>
 <button type="button" class="text" data-goal="defaults">恢复默认门槛</button><small id="gateDirty"></small></div></form></details>`
}
export function formalPanel(data){
 const {formal,goal,plan,facts}=data
 const gate=goal.gate||defaults(),b=facts?.benchmark
 const line=Object.entries(thresholds).map(([k,[label]])=>label+' '+(gate[k]??'未启用')).join(' · ')
 const block=(key,label)=>`<section class="purpose-stage"><h3>${label} · ${formal[key].length}</h3><ul>${formal[key].map(x=>'<li>'+esc(x)+'</li>').join('')||'<li>暂无</li>'}</ul></section>`
 const full=app.sets.find(x=>x.id==='full')
 const exact=full?plan.samples.filter(id=>full.samples.includes(id)).length:null
 return `<p>8 题用于日常检查，16 题用于重要修改。正式验收按每个配置完整覆盖 120 道基准题核对。独立输入门槛不能替代全量。</p>
  ${gateForm(gate)}<p class="small">${esc(line)} · ${esc(hearingModes[gate.hearingPolicy])}</p>
  ${formal?`<div class="purpose-stages">${block('met','已具备')}${block('gaps','已知限制')}${block('later','执行后判断')}</div>
  ${b.missing.length||b.extra.length||b.seen.length?`<details class="purpose-details"><summary>核对题目身份与曝光</summary>
  <p>缺少的基准题号　${b.available?b.missing.join('、')||'无':'本机基准不完整'}</p>
  <p>不在基准内的当前序号　${b.available?b.extra.join('、')||'无':'待核对'}</p>
  <p>已投递的当前序号　${b.seen.join('、')||'本机未查到，请另查外部历史'}</p></details>`:''}`:
  '<p>当前题单 '+plan.samples.length+' 题，'+(exact==null?'完整基准未就绪':'初步匹配 '+exact+'/120')+'。选定系统后再核对实际输入、复听和费用条件。</p>'}
  <div class="buttons">${link('compare?fromPlan=1','多路同题与验收','arrow','secondary')}<small>进入既有报告手动核对，未发起执行或冻结。</small></div>`
}

export function overview(data,n){
 const title=headline(data,n)
 return '<strong>'+esc(title[0])+'</strong>'+title.slice(1).map(x=>'<span>'+esc(x)+'</span>').join('')
}
export function body(data,n){
 const {plan,goal:g,view:v,reference:r,sets}=data
 const verify=g.kind==='verify',formal=g.kind==='formal'
 return `${source(data)}
  <div class="purpose-lead" id="goalSummary" role="status">${overview(data,n)}</div>
  ${lockNote(plan)?'<p class="hint">'+esc(lockNote(plan))+'</p>':''}
  ${formal?formalPanel(data):''}
  ${!formal&&!r&&verify?'<p>只有确认历史参照后，才能知道原问题分母。未选时保留当前版本、题单与费用。</p>':''}
  ${!formal&&v?pairSummary(v):''}
  ${v&&r&&!formal?windowMarkup(v,n):''}
  ${v?duplicates(v)+delivery(v):''}
  ${r&&!formal?`<div class="purpose-actions"><button type="button" data-goal="alternatives" class="secondary">比较专项方案</button>
   <small>原错题与同类对照 ${sets.focus.length} 题${sets.only.length?' · 仅查抢答 '+sets.only.length+' 题可试选':''}。切换受检侧只更新建议，试选应用前保留当前题单。</small></div>
   <div id="purposeChoices" aria-live="polite"></div>`:''}
  ${v&&r&&!formal?historical(v):''}
 `
}
