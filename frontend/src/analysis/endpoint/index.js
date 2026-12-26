import {app,api,main,title,link,empty,options,esc,go} from '../../ui.js'
import {normalize,validate} from './policies.js'
import {observations} from './observed.js'
import {showResults} from './results.js'
import {simulator} from './simulator.js'

const origins={manual:'人工核对',assisted:'AI 辅助核对',reference:'原集依据',unknown:'核对来源未注明',record:'仅有原时序判据'}
const languages={zh:'中文',cmn:'中文',en:'英语',id:'印尼语',ja:'日语',ko:'韩语',es:'西班牙语',fr:'法语',de:'德语'}
const unique=values=>[...new Set(values)]
function template(job,windows){
 const data={version:1,job,detector:'',causal:false,stepMs:50,
  rows:windows.map(({kind,sample,originMs})=>({kind,sample,originMs,frames:[]}))}
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 a.download='判停窗口-'+job+'.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

export async function endpoint(id,rev){
 const [batch,slot='B']=(id||'').split('~')
 if(!app.admin){main.innerHTML=empty('需要管理权限','请先验证管理权限，再读取标注时序。',link('home','返回总览'));return}
 if(!/^[a-zA-Z0-9_-]{1,36}$/.test(batch)||!(/^[B-E]$/).test(slot))throw Error('请从任务报告或时序复核选择批次。')
 const [job,records,seed]=await Promise.all([api('jobs/'+batch+'/endpoint?candidate='+slot),api('endpoint/'+batch),
  api('endpoint-scores/'+batch).catch(()=>({failed:true}))])
 if(rev!==app.revision)return
 const back=link('report/'+batch+'/all?vs='+slot,'原报告','back')+link('labels/timing/'+batch+'~'+slot,'时序复核','ear')
 // 历史批次可能只保留用例判据而没有标注条目。展示实测，但不把原判当作新的模拟窗口。
 const batchIds=new Set(job.rows.map(r=>r.sample))
 const samples=app.samples.filter(s=>batchIds.has(s.id)&&['WAIT_REPLY','REPLY'].includes(s.labelScope))
 const replies=new Set(samples.map(s=>s.id)),frozen=new Set(records.map(w=>w.sample))
 const legacy=samples.filter(s=>!frozen.has(s.id)).map(s=>({
  sample:s.id,source:'record',kind:s.labelScope==='WAIT_REPLY'?'pause':'end',lang:''
 }))
 if(!records.length&&!legacy.length){main.innerHTML=empty('没有接话证据','本批未找到可核对的接话题或冻结边界。',back);return}
 const {windows,conflicts}=normalize(records)
 const rows=observations(job,[...records,...legacy])
 const langs=Object.fromEntries(unique(rows.map(r=>r.lang)).map(code=>[code||'-',Object.hasOwn(languages,code)?languages[code]:code||'未注明']))
 const sources=Object.fromEntries(unique(rows.map(r=>r.source)).map(code=>[code,origins[code]]))
 const slots=job.plan.targets.slice(1).map((_,i)=>String.fromCharCode(i+66))
 if(slots.length&&!slots.includes(slot))throw Error('所选对照版本不在本批。')
 const names=[job.rows.find(r=>r.a)?.a.target,job.rows.find(r=>r.b)?.b.target]
 main.innerHTML=title('判停策略分析',job.title+' · 原始实播与离线检测分开核对。',back)+
 `<div class="epRoot">
 <section class="panel epBar">
  ${slots.length>1?`<label>候选版本<select data-slot>${options(Object.fromEntries(slots.map(s=>[s,s])),slot)}</select></label>`:''}
  <label>语种<select data-lang>${options({'':'全部语种',...langs},'')}</select></label>
  <label>边界来源<select data-origin>${options({'':'全部来源',...sources},'')}</select></label>
  <div class="epLabels">${names.map((key,i)=>key?'<div><b class="epColor'+i+'">'+(i?slot:'A')+'</b>　'+esc(job.names[key])+'</div>':'').join('')}</div>
 </section>
 ${legacy.length?'<p class="epNotice">有 '+legacy.length+' 题仅保留原接话判据，缺少可核验的原标注条目。保留实播统计，不参与模拟。</p>':''}
 <section class="panel" data-actual></section>
 <section class="panel">
  <div class="epHead"><h2>离线策略模拟</h2><span class="small">仅在本页计算 · 不修改线上配置</span></div>
  <div class="epBar"><label>策略类型<select data-method>
   <option value="rule">固定静音超时</option><option value="model" disabled>因果分数与超时</option>
  </select></label><span data-state role="status" class="small"></span></div>
  <div data-policy></div>
  <details class="epHelp"><summary>计算口径与导入分数</summary>
  <p>用原标注确认的停顿起点和句末作为计时零点。相同音频同一时点只模拟一次，有冲突的窗口不参与。本批排除冲突 ${conflicts} 项。按冻结来源区分人工、AI 辅助、原集和来源未注明，不能作为人工验收结论。</p>
  <p>假定窗口内静音连续。达到最短静音后，首个不低于阈值的分数触发判停。没有命中时按超时判停。续说前判停计误截，恰逢续说则继续听。固定规则只计超时。误截率分母为有效停顿，平均等待分母为冻结句末，未触发也按超时值计入。未模拟计算耗时、网络、门控、回答生成和播放。</p>
  <p>只接受本批完整 JSON。下载全部窗口模板，填写检测器和版本、步长（10、20、25、50 或 100 ms），确认只听取已到达的音频后将 causal 设为 true。每帧格式为 [判定毫秒, 已听至毫秒, 句末概率]，时间相对冻结起点，以一个步长起算。停顿取至续说前，句末建议取 2000 ms。文件声明和时间戳不能独立证明模型没有接触未来音频。</p>
  <div class="epBar"><button type="button" data-template>下载窗口模板</button>
   <label>本地导入 · 不上传<input data-file type="file" accept=".json,application/json"></label>
   <button type="button" data-reset>恢复本批默认</button></div><p data-error role="alert"></p>
  </details>
 </section></div>`
 const root=main.querySelector('.epRoot'),q=s=>root.querySelector(s)
 const language=q('[data-lang]'),source=q('[data-origin]'),method=q('[data-method]')
 let scores=null,origin=''
 function scope(item){
  return (!language.value||language.value===(item.lang||'-'))&&(!source.value||source.value===item.source)
 }
 function drawPolicy(){
  const eligible=windows.filter(scope)
  const usable=eligible.some(w=>w.kind==='pause')&&eligible.some(w=>w.kind==='end')
  method.disabled=!usable
  q('[data-template]').disabled=q('[data-file]').disabled=!windows.length
  const count=k=>eligible.filter(w=>w.source===k).length
  const info=Object.keys(origins).filter(k=>count(k)).map(k=>origins[k]+' '+count(k)).join(' · ')
  q('[data-state]').textContent=(scores?(method.value==='model'?origin+' · ':''):seed.failed?'本机分数读取失败，仅启用固定规则。':'无连续分数，仅启用固定规则。')+info
  simulator(q('[data-policy]'),eligible,rows,method.value==='model'?scores:null,slot)
 }
 function draw(){
  showResults(q('[data-actual]'),job,slot,rows.filter(r=>scope(r)&&replies.has(r.sample)))
  drawPolicy()
 }
 function load(pack){
  scores=pack?validate(pack,batch,windows):null
  origin=pack===seed.pack?'本机预置分数':'本页导入的分数'
  method.options[1].disabled=!scores
  method.value=scores?'model':'rule'
  q('[data-error]').textContent=''
 }
 if(q('[data-slot]'))q('[data-slot]').onchange=e=>go('endpoint/'+batch+'~'+e.target.value)
 language.onchange=source.onchange=draw
 method.onchange=drawPolicy
 q('[data-template]').onclick=()=>template(batch,windows)
 const file=q('[data-file]')
 file.onchange=async()=>{
  const input=file.files[0]
  if(!input)return
  file.disabled=true;q('[data-reset]').disabled=true
  try{
   if(input.size>8*1024*1024)throw Error('分数文件不能超过 8 MiB。')
   const pack=JSON.parse(await input.text())
   if(!pack)throw Error('缺少分数包。')
   load(pack);drawPolicy()
  }catch(e){q('[data-error]').textContent=(e instanceof SyntaxError?'无法解析 JSON。':e.message)+' 已保留原策略。'}
  finally{file.disabled=false;file.value='';q('[data-reset]').disabled=false}
 }
 function reset(){
  try{load(seed.pack)}
  catch(e){load(null);q('[data-error]').textContent='预置分数不可用。'+e.message}
 }
 q('[data-reset]').onclick=()=>{reset();drawPolicy()}
 reset();draw()
}
