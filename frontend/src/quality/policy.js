import {app,main,$,api,esc,button,chip,link,title,dialog,options,empty,busy,modal,toast,go,date} from '../ui.js'
import {conditions,root} from './forms.js'
import {subjects} from './choice.js'

const status={SHADOW:'试算中',ACTIVE:'已启用',STOPPED:'已撤回',BLOCKED:'已转人工'}
const actions={sample:'抽取留出样本',enable:'启用本组采纳',collect:'处理现有候选',stop:'停用并撤回',restart:'用新样本重新试算'}
const origins={upload:'导入录音',sample:'自有用例',call:'录音复听'}
const name=s=>[s.language,conditions[s.quality],s.scene,origins[s.source],subjects[s.field]].join(' · ')
const describe=s=>`<h3>${esc(name(s))}</h3><p class="small">${s.engine==='basic'?'基础分段':'本机语音模型'} · ${esc(s.revision.slice(0,12))} · ${esc(s.rule)}</p>`
const needed=risk=>Math.ceil(Math.log(.05)/Math.log1p(-risk/100))
const upper=n=>n?(-Math.expm1(Math.log(.05)/n)*100).toFixed(4)+'%':'—'
const operator=`<label>操作人代号<input name="operator" required maxlength="60" placeholder="记录谁调整了本组策略"></label>`
function create(pool){
 dialog('新建试算',`<form id="pilot">
  <label>候选组<select name="key">${options(Object.fromEntries(pool.map(x=>[x.key,name(x.scope)+' · '+x.scope.revision.slice(0,8)])),pool[0].key)}</select></label>
  <div class="qPair"><label>误采纳容忍上限（%）<input required type="number" name="risk" min="1" max="5" value="1"></label>
  <label>启用后抽检比例（%）<input required type="number" name="sampleRate" min="10" max="100" value="20"></label></div>
  <div id="pilotNeed" class="qCallout" role="status"></div>${operator}
  <p class="small">上限是本次试算的目标。每组按零错误、单侧 95% 上界检查。上限与比例会在本组固定。新建后不会立即采纳。</p>
  <div class="buttons end"><button class="primary">仅开始试算</button></div></form>`)
 const f=$('#pilot'),v=f.elements
 const refresh=()=>{
  const x=pool.find(p=>p.key===v.key.value),risk=+v.risk.value
  $('#pilotNeed').textContent=risk>0&&risk<=5?'当前有 '+x.holdout+' 个独立留出组（'+x.candidates+' 个片段），目标至少 '+needed(risk)+' 组，另有 '+x.live+' 条内部候选。':'请输入 1 至 5 的整数'
 }
 f.oninput=refresh;refresh()
 f.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   await api(root+'policies',{key:v.key.value,risk:+v.risk.value,sampleRate:+v.sampleRate.value,operator:v.operator.value})
   if(!f.isConnected)return
   modal.close();go('labels/policies')
  })
 }
}
function control(c,action){
 const p=c.policy,high=['restart','enable','stop','collect'].includes(action)
 const notes={sample:'从未使用过的独立留出组随机抽取，每组一个。两人分别判断，有分歧时交第三人核对。',
  enable:'当前证据已达到本组条件。现有和新到的匹配候选将纳入内部采纳，按比例先扣留抽检。不会修改人工标注、参考答案或训练授权。',
  collect:'重新检查当前适用范围，最多处理 200 个尚未处理的片段。抽检项目在核对前暂不使用。',
  stop:'该组的机器结果会立即退出内部检索和定位。已提交的人工标注和历史审查证据不会修改。',
  restart:'下一轮沿用原配置，必须使用新的独立留出组。旧结果保持撤回。'}
 dialog(actions[action],`<form id="changePolicy">${describe(p.scope)}<p>${notes[action]}</p>
  <div class="qCallout">留出通过 ${c.gauge.passed} / ${c.gauge.required} 组 · 可补样 ${c.available} 组 · 匹配候选 ${c.live} 条 · 抽检 ${p.rate}%</div>
  ${operator}${high?`<label class="inline"><input type="checkbox" required name="confirmed">确认对这一组执行「${actions[action]}」</label>`:''}
  <div class="buttons end"><button class="primary">${actions[action]}</button></div></form>`)
 const f=$('#changePolicy')
 f.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   const response=await api(root+'policies/'+p.id,{epoch:p.epoch,action,operator:f.elements.operator.value,confirmed:!!f.elements.confirmed?.checked})
   if(!f.isConnected)return
   modal.close()
   if(response.round)go('labels/audit/'+response.round)
   else {toast(response.added!=null?'内部采纳 '+response.added+' 条，抽检 '+response.held+' 条':'已更新策略');go('labels/policies')}
  })
 }
}
function card(c,i){
 const p=c.policy,g=c.gauge,missing=Math.max(0,g.required-g.sampled)
 const run=(key,primary=false)=>button('policy:'+i+':'+key,actions[key],null,primary?'primary':'secondary')
 const active=p.state==='ACTIVE'&&g.ready
 const invalid=g.stale||g.failed
 const summary=active?'本组内部采纳已启用':invalid?'有失效或错误证据，需使用新留出组':p.state==='STOPPED'||p.state==='BLOCKED'?p.notice:
  g.ready?'已达到目标，等待人工启用':g.pending?'还有 '+g.pending+' 份未完成判断':missing?'还需 '+missing+' 个独立留出组':'等待审核'
 return `<section class="panel pad qPolicy"><div class="spread"><div>${describe(p.scope)}</div>
  ${chip(invalid?'已转人工':status[p.state],active?'green':p.state==='SHADOW'?'blue':'amber')}</div>
  <div class="qGate"><div><div class="spread"><b>${esc(summary)}</b><span>${g.passed} / ${g.required} 组</span></div>
  <div class="meter"><i style="width:${Math.min(100,g.passed/g.required*100)}%"></i></div>
  <p class="small">已抽 ${g.sampled} · 待定 ${g.pending} · 误放或无法确认 ${g.failed} · 失效 ${g.stale} · 可补样 ${c.available}</p></div>
  <div><small>单侧 95% 上界</small><strong>${g.upper95==null?'—':upper(g.passed)}</strong><small>目标 ≤ ${p.risk}%</small></div>
  <div><small>内部生效</small><strong>${c.effective}</strong><small>抽检 ${p.rate}%</small></div></div>
  <div class="buttons">
  ${p.state==='SHADOW'&&!invalid&&missing&&c.available?run('sample',true):''}
  ${p.state==='SHADOW'&&g.ready?run('enable',true):''}
  ${active&&c.unprocessed?run('collect',true):''}
  ${['SHADOW','ACTIVE'].includes(p.state)?run('stop'):run('restart')}
  ${c.rounds.length?link('labels/audit/'+c.rounds[0].id,'最近抽审','ear','text'):''}</div>
  <details><summary>第 ${p.epoch} 轮 · 抽审与操作记录</summary>
   ${c.rounds.map(r=>`<div class="qLog">${link('labels/audit/'+r.id,'第 '+r.epoch+' 轮 · '+(r.kind==='SPOT'?'采纳抽检':'留出校准'),null,'text')}
    <span>${r.total} 条 · 未收齐 ${r.pending} · 分歧 ${r.disputes} · 不符 ${r.errors||0}</span><small>${date(r.created)}</small></div>`).join('')}
   ${c.log.map(l=>`<p>${date(l.created)} · ${esc(l.operatorName)} · ${esc(l.note)}</p>`).join('')}</details></section>`
}
export async function policyBoard(rev,nav,summary){
 const {options:pool,cards}=await api(root+'policies')
 if(rev!==app.revision)return
 const available=cards.filter(x=>x.policy.state==='ACTIVE'&&x.gauge.ready).length
 main.innerHTML=title('自动采纳','先用独立留出样本核对，再按组启用。仅处理低风险语音边界和内部检索标签。',
  button('reloadPolicy','刷新','repeat')+(pool.length?button('addPolicy','新建试算','add','primary'):link('labels','去选录音','back')))+nav+
  summary([['可新建试算',pool.length,'按语种、录音条件与场景区分'],['生效策略',available,'模型版本和字段须匹配'],
   ['内部采纳',cards.reduce((n,x)=>n+x.effective,0),'不计人工通过'],['转回人工',cards.filter(x=>x.policy.state==='BLOCKED'||x.policy.state==='ACTIVE'&&!x.gauge.ready).length,'证据不足时停止使用']])+
  (cards.length?cards.map(card).join(''):empty(pool.length?'发现可试算的录音组':'当前由人工确认',
   pool.length?'可先查看留出组数与所需证据。新建试算不会直接放行。':'新建录音时登记条件与场景，分别准备留出和评测录音。运行预标后，有低风险片段的组会出现在这里。',
   pool.length?button('startFirstPolicy','选择候选组','add','primary'):link('labels','返回语料标注','ear')))+
  `<section class="panel pad"><h2>如何判断证据够不够</h2>
  <div class="qPair"><label>独立留出组数<input type="number" min="0" max="1000000" value="30" id="auditEstimate"></label>
   <div id="estimateText" class="qCallout" role="status"></div></div>
  <p>这里按每组独立且零错误估算。一个说话人或一通录音里的多个片段不能重复计数。无论模型分数多高，参考动作、识别原话和训练导出均需要人工确认。</p>
  <details><summary>为什么没有候选</summary><p>仅收已登记录音条件与场景、保留本版引擎信息、从未由人改过的待核机器片段。排除训练材料、跨用途同源组、重叠、截断、明显疑点、短于 1 秒或长于 15 秒、离录音起止不足 140 毫秒的片段。检索标签还需有可用的本机转写。历史记录仍可人工核对。</p></details></section>`
 const estimate=()=>{
  const n=+$('#auditEstimate').value
  $('#estimateText').textContent=n>0&&n<=1000000&&Number.isInteger(n)?'若 '+n+' 组零错误，误放率的单侧 95% 上界约 '+upper(n)+'。要压到 1% 以内，至少需 299 组。':'请输入正整数。未填写时不估计误放率。'
 }
 $('#auditEstimate').oninput=estimate;estimate()
 for(const b of main.querySelectorAll('[data-act^="policy:"]')){
  const [,idx,act]=b.dataset.act.split(':')
  b.onclick=()=>control(cards[+idx],act)
 }
 for(const b of main.querySelectorAll('[data-act="addPolicy"],[data-act="startFirstPolicy"]'))b.onclick=()=>create(pool)
 $('[data-act="reloadPolicy"]').onclick=()=>go('labels/policies')
}
