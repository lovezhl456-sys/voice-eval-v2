import {app,main,$,draft,go,esc,api,button,link,title,options,chip,empty,dialog,modal,busy,routes,toast} from '../ui.js'
import {plansPath,frequency,days,gateEditor,gateFields,planFacts} from './shared.js'
import {mountSelection} from '../shared/selection.js'
import {localOnly,localReason,localButton,localHint} from '../shared/local-asr.js'

const wire={DIRECT:'直接回放',PHONE:'SIP 回放 · PCMU',PCMA:'SIP 回放 · PCMA'}
const label=s=>(s.originalNo?'#'+s.originalNo+' · ':'')+s.title
const blank=()=>({name:'',samples:[],targets:[],repeats:1,mode:'DIRECT'})
const snapshot=s=>({...s,samples:[...s.samples],targets:[...s.targets]})
const nick=t=>t.name+' · '+t.revision
const timeValue=t=>t?new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,16):''
const wireOptions=s=>options(wire,s.mode)
const targetChoice=(t,selected)=>`<label class="pick"><input type="checkbox" name="target" value="${t.id}" ${selected?'checked':''} ${!t.enabled&&!selected?'disabled':''}>
 <span><b>${esc(nick(t))}</b><p>${t.enabled?(localOnly(t)?'本机离线 · 仅原话识别':t.external?'需外发 · 单通预留 $'+t.reserve:'本机回声 · 仅验证时序'):'版本已停用，请更换'}</p></span><span data-reg-role="${t.id}"></span></label>`

async function prior(source){
 if(!source)return blank()
 const [kind,id,slot]=source.split('~')
 if(kind==='recipe'){
  const {input}=await api('recipes/'+id)
  return {...input,name:input.title}
 }
 if(kind==='draft')return {...blank(),samples:[...draft.samples],targets:[...draft.targets],repeats:draft.repeats,name:draft.title||'',mode:wire[draft.mode]?draft.mode:'DIRECT'}
 if(kind==='job'){
  const {plan:p}=await api('jobs/'+id)
  const chosen=slot||(p.basis?'B':'A')
  const targets=p.targets.filter((_,i)=>String.fromCharCode(65+i)!==chosen&&!p.basis)
  return {name:p.title.slice(0,95),mode:p.mode,repeats:p.repeats,samples:p.samples,targets,baseline:{job:id,slot:chosen}}
 }
 return blank()
}
export async function editor(action,source,rev){
 if(!app.regressionEnabled){main.innerHTML=empty('回归调度已关闭','现有轮次和报告仍可查看。',link('regression','回归计划'));return}
 if(!app.admin){main.innerHTML=empty('创建计划需要管理权限','验证后可设置范围、版本和运行时间。',button('unlock','管理授权'));return}
 const edit=action==='edit',promote=action==='baseline'
 const [book,batches,initial,recipes]=await Promise.all([
  edit||promote?api(plansPath+'/'+source):null,api('batches'),!edit&&!promote?prior(source):null,api('recipes')])
 if(app.revision!==rev)return
 const s=snapshot(book?.plan.definition.settings||initial)
 if(promote&&history.state?.regBase){
  s.baseline=history.state.regBase;s.rerun=false;s.targets=[]
 }
 const sets=app.sets.filter(g=>!g.paused&&g.samples.every(id=>app.samples.some(x=>x.id===id)))
 const inputs=new Map(app.samples.map(x=>[x.id,x]))
 const lines=batches.filter(b=>b.scope==='FIXED'&&['COMPLETED','PARTIAL'].includes(b.status))
  .flatMap(b=>Object.entries(b.slots).map(([slot,name])=>[b.id+'|'+slot,b.title+' · '+slot+' · '+name+' · '+b.id.slice(-6)]))
 const controls=app.targets.filter(t=>t.enabled||s.targets.includes(t.id))
 const basis=s.baseline?s.baseline.job+'|'+s.baseline.slot:''
 const initialSet=sets.find(x=>x.id===s.suite&&x.version===s.suiteVersion&&JSON.stringify(x.samples)===JSON.stringify(s.samples))
 const staleSet=s.suite&&!initialSet
 let group=initialSet,prepared=null,serial=0,changed=false
 const cal=s.calendar||{}
 const zones=[...new Set([cal.zone,Intl.DateTimeFormat().resolvedOptions().timeZone,'Asia/Shanghai','Asia/Tokyo','Asia/Singapore','Asia/Kolkata','UTC','Europe/London','Europe/Berlin','America/New_York','America/Los_Angeles','Australia/Sydney'].filter(Boolean))]
 main.innerHTML=title(book?'编辑回归计划':'创建回归计划','固定题目、系统和验收口径。试算与保存均不会发出录音。',link(book?'regression/plan/'+source:'regression','返回','back'))+
 `<form id="regEditor" class="plan regLayout"><div>
 <section class="panel pad"><div class="spread"><h2>1　回归范围</h2>${!book&&recipes.length?'<select id="fromRecipe" aria-label="从评测方案导入">'+options({'':'从评测方案导入',...Object.fromEntries(recipes.map(r=>[r.id,r.name]))},'')+'</select>':''}</div>
 <label>计划名称<input name="name" required maxlength="100" value="${esc(s.name)}" placeholder="例如 售后助手 · 关键改版"></label>
 <div class="buttons regPick">${sets.map(g=>button('regInputSet:'+g.id,g.name+' · '+g.samples.length+' 题',null,'secondary')).join('')}
 ${draft.samples.length?button('regInputSet:draft','当前草稿 · '+draft.samples.length+' 题'):''}${button('regPick','自选用例','library','text')}</div>
 ${staleSet?'<p class="regWarn">来源题集已发生变化。以下保留了原题目。重新选择上方题集可采用新修订，直接保存将按固定自选题处理。</p>':''}
 <div id="regSamples"></div>
 <div class="grid"><label>回放线路<select name="mode">${wireOptions(s)}</select></label>
 <label>每题遍数<input name="repeats" type="number" min="1" max="10" required value="${s.repeats}"></label></div></section>
 <section class="panel pad"><h2>2　基线与候选</h2>
 <label>对照版本<select name="base">${options({'':'先采集一版，完成后再设基线',...Object.fromEntries(lines)},basis)}</select></label>
 <label class="inline" id="rerunLabel"><input name="rerun" type="checkbox" ${s.rerun?'checked':''}>每轮重跑基线，计入新增通数和费用</label>
 <div class="spread"><b id="versionLabel"></b><div class="buttons">${localButton()}${button('addTarget','接入系统','add','text')}</div></div>
 <p id="regLocalHint" class="small" hidden>${localHint}</p>
 <div id="regTargets" class="stack">${controls.map(t=>targetChoice(t,s.targets.includes(t.id))).join('')||'<p>尚无启用的系统。可添加本机回声检查时序。</p>'}</div></section>
 <section class="panel pad"><h2>3　触发与验收</h2>
 <label>何时运行<select name="frequency">${options(frequency,cal.frequency||'MANUAL')}</select></label>
 <div id="clockFields"><div class="regFields"><label id="weekdayLabel">星期<select name="weekday">${options(days,String(cal.weekday||1))}</select></label>
 <label>当地时间<input type="time" name="time" value="${cal.frequency&&cal.frequency!=='MANUAL'?cal.time:'09:00'}"></label>
 <label>时区<select name="zone">${options(Object.fromEntries(zones.map(z=>[z,z])),cal.zone&&cal.frequency!=='MANUAL'?cal.zone:zones[0])}</select></label></div>
 <label>截止时间（可选，按浏览器本地时间）<input name="until" type="datetime-local" value="${timeValue(cal.until)}"></label>
 <p class="small">关闭网页后由本机服务执行，停机期间错过的排期不追拨。新外发目标始终需要再次确认。</p></div>
 ${gateEditor(s.gate)}</section></div>
 <section class="panel pad summary regSummary"><h2>本轮计划</h2><div id="regEstimate"></div>
 <div id="regValidation" class="regWarn" role="status"></div>
 <button id="regPreview" class="block primary">试算并核对</button>
 <button id="regSave" type="button" class="block primary" hidden>${book?'保存新修订':'保存为草稿'}</button>
 <p class="small">${book?'修改后回到草稿，需重新启用。原授权不会继承。':'保存后可立即运行一次。启用后才会响应排期或新版本。'}</p></section></form>`
 const form=$('#regEditor'),el=k=>form.elements.namedItem(k)
 const renderSamples=()=>{
  const chosen=s.samples.map(id=>inputs.get(id)).filter(Boolean)
  $('#regSamples').innerHTML=`<div class="tags">${chosen.slice(0,3).map(x=>chip(label(x))).join('')}${chosen.length>3?chip('另 '+(chosen.length-3)+' 题'):''}</div><p>${group?esc(group.name)+' · 修订 '+group.version+' · ':''}已选 ${chosen.length} 题${s.samples.length!==chosen.length?' · 有不可用题目，请重新选择':''}</p><div id="regSelection"></div>`
  mountSelection($('#regSelection'),chosen)
  for(const b of form.querySelectorAll('[data-act^="regInputSet:"]'))b.classList.toggle('selected',b.dataset.act==='regInputSet:'+group?.id)
 }
 const invalidate=()=>{
  changed=true;serial++;prepared=null
  $('#regSave').hidden=true;$('#regPreview').hidden=false
  const compared=!!el('base').value
  $('#rerunLabel').hidden=!compared
  $('#clockFields').hidden=el('frequency').value==='MANUAL'
  $('#weekdayLabel').hidden=el('frequency').value!=='WEEKLY'
  $('#versionLabel').textContent=compared?'候选系统 · 最多四个':'首次采集 · 请选择一个系统'
  const n=s.targets.length,calls=s.samples.length*Number(el('repeats').value||0)
  const add=compared&&el('rerun').checked?1:0
  const total=calls*(n+add)
  const samples=s.samples.map(id=>inputs.get(id))
  const reading=samples.length>0&&samples.every(x=>x?.labelScope==='ASR')
  const chooser=form.querySelector('[data-act="localAsr"]')
  if(chooser)chooser.hidden=!reading
  $('#regLocalHint').hidden=!reading||!app.localRecognition
  const localProblem=localReason(samples,el('mode').value,el('assessment').value)
  let wrongAsr=false
  for(const role of form.querySelectorAll('[data-reg-role]')){
   const i=s.targets.indexOf(role.dataset.regRole)
   const target=app.targets.find(t=>t.id===role.dataset.regRole)
   if(localOnly(target)&&target.enabled){
    const input=role.closest('label').querySelector('input')
    input.disabled=!!localProblem&&!input.checked
    role.closest('label').querySelector('p').textContent=localProblem||'本机离线 · 仅原话识别'
    if(localProblem&&i>=0)wrongAsr=true
   }
   role.innerHTML=i<0?'':chip(compared?'候选 '+String.fromCharCode(66+i):'采集 A','green')
  }
  $('#regEstimate').innerHTML=`<div class="sumline"><span>计划执行</span><strong>${total} 通</strong></div>
   <p>${s.samples.length} 题 × ${n+add} 版本 × ${el('repeats').value||0} 遍</p>
   <p>${!compared?'完成后可设为基线':add?'基线与候选一同执行':'沿用原对照，不重复执行基线'}</p>
   <p class="small">${esc(frequency[el('frequency').value])} · ${el('assessment').value==='TIMING'?'仅测时序':'内容与时序'}</p>`
  const bad=!s.samples.length?'请选择用例':s.samples.some(id=>!inputs.has(id))?'部分用例不可用，请重新选择':
   !n?'请选择系统':!compared&&n!==1?'首次只能采集一个版本，请先选择对照或移除多余候选':
   n>4?'请选择最多四个候选':total>2000?'每轮最多 2,000 通':s.samples.length>400?'每轮最多 400 题':
   s.targets.some(id=>!app.targets.find(t=>t.id===id)?.enabled)?'请替换已停用版本':wrongAsr?localProblem:''
  $('#regValidation').textContent=bad;$('#regPreview').disabled=!!bad
 }
 function read(){
  const data=Object.fromEntries(new FormData(form)),[job,slot]=data.base.split('|')
  const gate=Object.fromEntries(Object.keys(gateFields).map(k=>[k,data[k]===''?null:Number(data[k])]))
  gate.assessment=data.assessment;gate.hearingPolicy=data.hearingPolicy
  return {name:data.name.trim(),samples:[...s.samples],targets:[...s.targets],mode:data.mode,repeats:Number(data.repeats),
   baseline:job?{job,slot}:null,rerun:!!job&&el('rerun').checked,gate,
   suite:group?.id||null,suiteVersion:group?.version||null,
   calendar:{frequency:data.frequency,zone:data.zone,time:data.time,weekday:Number(data.weekday),until:data.until&&data.frequency!=='MANUAL'?new Date(data.until).getTime():null}}
 }
 form.addEventListener('regTarget',e=>{
  const t=e.detail
  const list=$('#regTargets')
  let field=Array.from(list.querySelectorAll('input')).find(x=>x.value===t.id)
  if(!field){
   if(!app.targets.some(value=>value.id===t.id))app.targets.unshift(t)
   list.querySelector(':scope > p')?.remove()
   list.insertAdjacentHTML('afterbegin',targetChoice(t,false))
   field=list.querySelector('input')
   invalidate()
  }
  if(!field.checked&&!field.disabled&&s.targets.length<(el('base').value?4:1))field.click()
  else if(!field.checked)toast(field.disabled?'请核对线路、题目和验收范围':'已达到可选版本数量，请先取消勾选其他版本')
  field.focus()
 })
 form.oninput=e=>{if(e.target.id!=='fromRecipe')invalidate()}
 form.onchange=e=>{
  const field=e.target
  if(field.name==='target')s.targets=field.checked?[...s.targets,field.value]:s.targets.filter(id=>id!==field.value)
  if(field.name==='base'&&field.value&&!s.samples.length){
   const [job]=field.value.split('|'),ticket=++serial
   api('jobs/'+job).then(({plan})=>{
    if(app.revision!==rev||ticket!==serial)return
    s.samples=plan.samples;el('mode').value=plan.mode;el('repeats').value=plan.repeats;group=null;renderSamples();invalidate()
   }).catch(err=>toast(err.message));return
  }
  invalidate()
 }
 form.onclick=e=>{
  const b=e.target.closest('[data-act]')
  if(!b)return
  const [act,id]=b.dataset.act.split(':')
  if(act==='regInputSet'){
   group=sets.find(g=>g.id===id)
   s.samples=[...(group?.samples||draft.samples)]
   if(!el('name').value)el('name').value=group?.name||'固定回放'
   renderSamples();invalidate()
  }
  if(act==='regPick')pickSamples(inputs,s.samples,ids=>{s.samples=ids;group=null;renderSamples();invalidate()})
 }
 if($('#fromRecipe'))$('#fromRecipe').onchange=e=>{
  if(e.target.value&&(!changed||confirm('使用方案重新填写当前计划？')))go('regression/new/recipe~'+e.target.value)
 }
 form.onsubmit=e=>{
  e.preventDefault()
  if(prepared){$('#regSave').click();return}
  const ticket=++serial
  busy(e.submitter,async()=>{
   try{
    const data=await api(plansPath+'/preview',read())
    if(ticket!==serial||app.revision!==rev)return
    prepared=data.definition
    $('#regEstimate').innerHTML=planFacts(prepared,data.upcoming)+
      '<details><summary>输入指纹与顺序</summary><ol class="regPrints">'+prepared.settings.samples.map((id,i)=>'<li>'+esc(label(inputs.get(id)))+' · '+prepared.fingerprints[i].slice(0,12)+'</li>').join('')+'</ol></details>'
    $('#regValidation').textContent=''
    $('#regPreview').hidden=true;$('#regSave').hidden=false
    $('#regSave').focus()
   }catch(err){if(ticket===serial)$('#regValidation').textContent=err.message}
  })
 }
 $('#regSave').onclick=e=>busy(e.currentTarget,async()=>{
  if(!prepared)return
  const response=await api(plansPath,{id:book?.plan.id,revision:book?.plan.revision||0,settings:prepared.settings,signature:prepared.signature})
  if(app.revision===rev){toast('已保存草稿，尚未启动');go('regression/plan/'+response.id)}
 })
 renderSamples();invalidate();changed=false
}
function pickSamples(inputs,ids,apply){
 const chosen=new Set(ids.filter(id=>inputs.has(id)))
 dialog('选择固定录音',`<input type="search" id="findInput" placeholder="题名或 #原题号" aria-label="选择固定录音">
 <div class="spread"><span id="pickedCount"></span><div class="buttons"><button id="pickMatches">选中筛选结果</button><button id="clearInputs">清空</button></div></div>
 <div class="scrollRows" id="pickInputs"></div><div class="buttons end">${link('library','去用例库')}<button class="primary" id="putInputs">使用所选</button></div>`,'wide')
 const all=[...inputs.values()]
 const visible=()=>{const q=$('#findInput').value.toLowerCase().trim()
  return all.filter(x=>/^#\d+$/.test(q)?String(x.originalNo)===q.slice(1):label(x).toLowerCase().includes(q))}
 const count=()=>{$('#pickedCount').textContent='已选 '+chosen.size+' / 400 题';$('#putInputs').disabled=!chosen.size||chosen.size>400}
 const draw=()=>{
  $('#pickInputs').innerHTML=visible().map(x=>`<label class="inline"><input type="checkbox" value="${x.id}" ${chosen.has(x.id)?'checked':''}>${esc(label(x))}</label>`).join('')||'<p>没有匹配的题目。</p>'
  count()
 }
 $('#findInput').oninput=draw
 $('#pickInputs').onchange=e=>{if(e.target.checked)chosen.add(e.target.value);else chosen.delete(e.target.value);count()}
 $('#pickMatches').onclick=()=>{for(const x of visible())chosen.add(x.id);draw()}
 $('#clearInputs').onclick=()=>{chosen.clear();draw()}
 $('#putInputs').onclick=()=>{apply([...chosen]);modal.close()}
 draw()
}
