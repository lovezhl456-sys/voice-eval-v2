import {api,app,busy,dialog,esc,date,link,modal,toast} from '../../ui.js'
import {preparePlan} from '../../labeling/cases.js'
import {route,summary} from './data.js'

export async function recent(desk){
 const rows=await api('answers/recent')
 if(!desk.alive())return
 dialog('回答复核任务',`<section id="ansRecent">
  <p class="small">按实际采集批次与系统版本汇总最近 40 组，进行中的排在前面。同一通选用两路模型，计两项任务。引用的基线回到原批次。</p>
  ${rows.length?rows.map(t=>`<article class="ansRecord">
   <b>${esc(t.title)} · ${esc(t.slot)}</b>
   <p>${t.calls} 通 · 完成 ${t.doneCount} / ${t.total} 项${t.activeCount?' · 处理中 '+t.activeCount+' 项':''}${t.pausedCount?' · 暂停或异常 '+t.pausedCount+' 项':''}</p>
   <div class="spread"><small>最近更新 ${date(t.updated)}</small>
    ${link(route(t.job,t.slot==='A'?'B':t.slot,t.focus),'查看原通话','arrow','text')}</div></article>`).join(''):'<p class="hint">还没有本机任务。选中批次后可先核对一通，或从筛选结果批量处理。</p>'}
 </section>`)
 const host=modal.querySelector('#ansRecent')
 host.onclick=e=>{if(e.target.closest('a'))modal.close()}
}

export function chooseRetest(calls,job){
 const available=new Set(app.samples.filter(s=>s.fromLabel).map(s=>s.id)),items=new Map()
 for(const v of calls){
  if(!v.scan.required||!available.has(v.pair.sample))continue
  const id=v.pair.sample
  if(!items.has(id))items.set(id,{id,title:v.pair.title,notes:[],targets:new Set()})
  const item=items.get(id)
  for(const take of v.pair.versions)item.targets.add(take.take.target)
  item.notes.push('#'+v.pair.n+' '+v.side+' · '+summary(v))
 }
 const list=[...items.values()]
 if(!list.length){toast('当前筛选没有可复测的接话题');return}
 dialog('用复听结果调整选题',`<section id="ansRetest">
  <p class="hint">仅列出当前筛选中要求回答的题。按用例去重，同题多遍或多个版本只带入一次，保留原选区和判据。使用新题时可先延长收音。</p>
  <label class="inline"><input type="checkbox" id="ansAgainAll" checked>选择全部 ${list.length} 道用例</label>
  <div class="ansChoices">${list.map((v,i)=>`<label class="inline"><input type="checkbox" data-retest="${i}" checked>
   <span>${esc(v.title)}<small>${esc(v.notes.join(' / '))}</small></span></label>`).join('')}</div>
  <p class="small" id="ansAgainEstimate" role="status"></p>
  <p class="small" id="ansReuseEstimate"></p>
  <p class="small">全量重跑按当前对照的原版本各一次估算。草稿不继承系统选择、授权、排期或人工意见。新选版本和费用以预检为准，不会自动重拨。</p>
  <div class="buttons end"><span id="ansAgainCount" aria-live="polite"></span>
  ${job.reuseA?'<button data-mode="basis">引用 A，只测候选</button>':''}
  ${app.regressionEnabled?'<button data-mode="reg">创建回归草稿</button>':''}
  <button data-mode="eval" class="primary">新建评测草稿</button></div>
 </section>`)
 const host=modal.querySelector('#ansRetest'),all=host.querySelector('#ansAgainAll')
 const boxes=[...host.querySelectorAll('[data-retest]')],buttons=[...host.querySelectorAll('[data-mode]')]
 const checked=()=>boxes.filter(x=>x.checked).map(x=>list[Number(x.dataset.retest)].id)
 function sync(){
  const ids=new Set(checked()),n=ids.size
  const rows=list.filter(v=>ids.has(v.id))
  const total=rows.reduce((sum,row)=>sum+row.notes.length,0)
  const versions=rows.flatMap(row=>[...row.targets].map(id=>app.targets.find(t=>t.id===id)))
  const available=versions.every(t=>t&&t.enabled&&t.reserve!=null&&Number.isFinite(Number(t.reserve)))
  const cost=available?versions.reduce((sum,t)=>sum+Math.round(Number(t.reserve)*1e6),0)/1e6:null
  host.querySelector('#ansAgainEstimate').textContent=n?'选中记录 '+total+' 通，合并同题后 '+n+' 题。预计重跑 '+versions.length+
    ' 通，'+(cost==null?'原配置不完整，需重新预检':'按原配置预留 $'+cost+'。'):'请选择要复测的题目。'
  host.querySelector('#ansReuseEstimate').textContent=!n?'':job.reuseA?
   '跨批对照可引用原任务 A 版 '+n+' 通，只需新测候选 '+n+' 通。候选费用选定版本后预检。':
   '本次按题去重，无法直接引用 A 版。可在原报告按实际版本和遍次核对。'
  all.checked=n===list.length;all.indeterminate=!!n&&n<list.length
  host.querySelector('#ansAgainCount').textContent='已选 '+n+' 题'
  for(const b of buttons)b.disabled=n===0
 }
 host.onchange=e=>{if(e.target===all)for(const x of boxes)x.checked=all.checked;sync()}
 for(const b of buttons)b.onclick=()=>busy(b,()=>{
  const samples=checked()
  const basis=b.dataset.mode==='basis'&&job.reuseA?job.id:''
  preparePlan(samples,(basis?'回答复测 · 引用 A · ':'回答复测 · ')+samples.length+' 题',b.dataset.mode==='reg',basis)
 })
 sync()
}
