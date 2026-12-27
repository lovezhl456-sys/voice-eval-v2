import {app,main,esc,title,empty,link,busy,toast,chip,fail} from '../../ui.js'
import {releaseListen} from '../listen.js'
import {preparePlan} from '../cases.js'
import {request,entries,watchDesk} from './selection.js'
import {key,active,approved,fresh,answerPending,risk,gaps,caption,status,dollars} from './evidence.js'
import {authorize} from './approval.js'
import {review} from './review.js'
import {report} from './summary.js'
import {extraGroups,rank} from './evidence.js'

const groups={
 all:['全部',()=>true],priority:['选区有提示',risk],answer:['待核内容',answerPending],
 gaps:['证据待补',r=>gaps(r).length>0],timing:['只核时序',r=>!r.source.reply],new:['可起草',fresh],done:['已核准',approved]
}
const filters={...groups,...extraGroups}
function notices(missing){
 if(!missing.length)return ''
 return '<details class="semSkipped"><summary>有 '+missing.length+' 项无法转题，查看原因</summary>'+
  missing.map(m=>'<p>'+link('labels/'+m.id,m.name||'回查录音',null,'text')+' '+esc(m.why)+'</p>').join('')+'</details>'
}
function counts(rows,chosen){
 return Object.entries(groups).map(([k,[name,test]])=>`<button type="button" data-group="${k}" aria-pressed="${chosen===k}"><span>${name}</span><b>${rows.filter(test).length}</b></button>`).join('')
}
function record(r,current,picks){
 const s=r.source,id=key(r)
 return `<li class="${r===current?'selected':''}"><input type="checkbox" aria-label="选择 ${esc(s.name)}" data-pick="${id}" ${picks.has(id)?'checked':''} ${fresh(r)?'':'disabled'}>
  <button type="button" data-key="${id}" aria-current="${r===current}"><b>${esc(s.name)}</b>
  <span>${caption(r)}　${gaps(r).length?'<em>待补证据</em>':risk(r)?'<em>需复听</em>':''} ${esc(status(r))}</span></button></li>`
}

export async function semantic(scope,rev){
 const alive=()=>app.revision===rev
 const back=link('labels','标注库','back')
 const [target,sample]=scope?.split('~')||[]
 const preset=Object.hasOwn(filters,target)?target:'all'
 const list=await entries(Object.hasOwn(filters,target)?undefined:target)
 if(!alive())return
 if(!list.length||list.length>100){
  main.innerHTML=empty(list.length?'请先缩小范围':'暂无可转题的录音',list.length?'回到标注库勾选不超过 100 份录音。':'先核实语料用途，确认时序和助手动作后再来。',back)
  return
 }
 const read=()=>request('read',list)
 const result=await read()
 if(!alive())return
 if(sample)result.rows=result.rows.filter(r=>r.source.linked===sample)
 if(!result.rows.length){
  main.innerHTML=empty('暂时无法转题','请核对最新标注、用途和时序。',back)+notices(result.missing)
  return
 }
 let rows=result.rows.sort((a,b)=>rank(a)-rank(b)),current=null,dirty=false,saving=false,timer
 let group=preset,split='',query='',ticket=0
 const picks=new Set(),lifetime=new AbortController()
 const leave=()=>{
  if(saving){toast('正在核准，请稍候');return false}
  if(dirty&&!window.confirm('当前判据有未保存的修改。放弃修改并离开吗？'))return false
  dirty=false
  return true
 }
 watchDesk({url:location.hash,leave,dispose(){lifetime.abort();clearTimeout(timer);ticket++;releaseListen()}})
 window.addEventListener('beforeunload',event=>{
  if(dirty||saving){event.preventDefault();event.returnValue=true}
 },{signal:lifetime.signal})
 main.innerHTML=title('语义标注与转题','按已确认的时序和回放选区准备草稿。人工核准后生成用例，已有关联时复用原题。',back+
    (scope?link('labels/semantic','全部时序题','library'):'')+'<button type="button" id="semReport">本批核对</button><button type="button" id="semPlan">已核准题去评测</button>')+
  `<section class="semDesk">
   ${notices(result.missing)}
   <div class="semMetrics" aria-label="按题筛选"></div>
   <div class="semProgress" aria-live="polite"></div>
   <div class="semGrid">
   <section class="panel semQueue">
    <div class="semFilters"><input type="search" id="semQuery" placeholder="查题名或录音" aria-label="查题名或录音">
    <select id="semSplit" aria-label="录音用途"><option value="">全部用途</option><option value="holdout">留出</option><option value="evaluation">评测</option><option value="dev">开发</option></select></div>
    <div class="semChoose"><label class="semTick"><input type="checkbox" id="semAll"><span></span></label>
     <button id="semGenerate" type="button" class="primary">Astra 起草</button></div>
    <ul></ul>
   </section>
   <section class="panel semCase"></section></div></section>`
 const desk=main.querySelector('.semDesk')
 const one=q=>main.querySelector(q)
 const generate=one('#semGenerate'),all=one('#semAll'),detail=one('.semCase'),ul=one('.semQueue ul'),plan=one('#semPlan')
 const base=()=>rows.filter(r=>(!split||r.source.split===split)&&(!query||[r.source.name,r.source.preview.title,r.source.linked].join(' ').toLowerCase().includes(query)))
 const visible=()=>base().filter(filters[group][1])
 const selected=()=>visible().filter(r=>fresh(r)&&picks.has(key(r)))
 const live=()=>alive()&&desk.isConnected
 const controls=()=>{
  const n=selected().length,m=visible().filter(fresh).length
  all.disabled=!m||m>100
  all.checked=!!m&&m===n;all.indeterminate=n>0&&n<m
  all.nextElementSibling.textContent='可选 '+m+' 题'
  generate.textContent='Astra 起草'+(n?' · '+n:'')
  generate.disabled=!n||n>100||dirty||saving
  const total=visible().filter(approved).length
  plan.disabled=!total
  plan.textContent='已核准题去评测 · '+total
 }
 function summary(){
  const scopeRows=base()
  const tasks=scopeRows.map(r=>r.task).filter(Boolean),open=rows.filter(active)
  const todo=scopeRows.filter(r=>!approved(r)&&r.task?.state==='DONE').length
  const unknown=tasks.filter(t=>t.state==='UNKNOWN').length
  const amount=tasks.reduce((n,t)=>n+(t.nanoUsd||0),0)
  const batches=[...new Set(open.filter(r=>r.task.state==='QUEUED').map(r=>r.task.batch))]
  one('.semProgress').innerHTML=`<span>${scopeRows.filter(r=>r.source.linked).length} 题复用原题 · ${scopeRows.filter(r=>!r.source.linked).length} 题待生成</span>
   ${extraGroups[group]?`<b>${extraGroups[group][0]} · ${visible().length} 题</b>`:''}
   <span>${chip('草稿待核 '+todo,todo?'amber':'')} ${open.length?chip('处理中 '+open.length,'blue'):''}</span>
   <button type="button" id="semUrgent" class="text">优先复听 · ${scopeRows.filter(extraGroups.urgent[1]).length}</button>
   <span>${tasks.length?'各题最近回执合计 '+dollars(amount)+(unknown?' · '+unknown+' 题费用待核':''):'仅在确认发送后调用模型'}</span>
   ${batches.map(b=>`<button type="button" class="text" data-cancel="${b}">停止后续发送${batches.length>1?' · '+b.slice(0,6):''}</button>`).join('')}`
  one('.semMetrics').innerHTML=counts(base(),group)
 }
 function paint(focus=false){
  const items=visible(),old=ul.scrollTop
  ul.innerHTML=items.map(r=>record(r,current,picks)).join('')||'<li class="small">该筛选下没有题目</li>'
  ul.scrollTop=old
  if(focus)ul.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'})
  controls();summary()
 }
 function edit(){
  releaseListen()
  if(!current){
   detail.innerHTML=empty('该筛选下没有题目','切换到「全部」或清除筛选即可继续。')
   return
  }
  const editing=current
  review(detail,editing,{
   alive:()=>live()&&editing===current,
   toggle:()=>{
    if(!leave())return false
    picks.delete(key(editing))
    const old=editing.source
    editing.source=editing.alternative
    editing.alternative=old
    if(!visible().includes(current))group='all'
    paint(true);edit()
    return true
   },
   next:()=>{
    if(!leave())return
    const items=visible()
    current=items[(items.indexOf(current)+1)%items.length]
    paint(true);edit();detail.scrollIntoView({block:'start'})
   },
   dirty:value=>{dirty=value;controls()},
   saving:value=>{saving=value;controls()},
   saved:async()=>{
    const q=await request('read',[{id:editing.source.pin.id,version:editing.source.pin.version}])
    if(!live())return
    const actual=q.rows.find(r=>key(r)===key(editing))
    if(!actual)throw new Error('已保存，请重新打开核对最新用例')
    Object.assign(editing,actual)
    picks.delete(key(editing))
    if(!visible().includes(current))current=visible()[0]
    edit();paint(true)
   }
  })
 }
 function filter(){
  picks.clear();current=visible()[0]
  ul.scrollTop=0;paint();edit()
 }
 one('#semQuery').oninput=e=>{
  if(!leave()){e.target.value=query;return}
  query=e.target.value.trim().toLowerCase();filter()
 }
 one('#semSplit').onchange=e=>{
  if(!leave()){e.target.value=split;return}
  split=e.target.value;filter()
 }
 const selectGroup=k=>{
  if(!leave())return false
  group=k;filter()
  return true
 }
 one('#semReport').onclick=()=>report(base(),selectGroup)
 one('.semMetrics').onclick=e=>{
  const b=e.target.closest('[data-group]')
  if(b)selectGroup(b.dataset.group)
 }
 ul.onclick=e=>{
  const b=e.target.closest('[data-key]')
  if(!b||!leave())return
  current=rows.find(r=>key(r)===b.dataset.key)
  paint();edit()
  ul.querySelector('[aria-current=true]')?.focus({preventScroll:true})
 }
 ul.onchange=e=>{
  const id=e.target.dataset.pick
  if(e.target.checked)picks.add(id);else picks.delete(id)
  controls()
 }
 all.onchange=()=>{
  for(const r of visible().filter(fresh))if(all.checked)picks.add(key(r));else picks.delete(key(r))
  paint()
 }
 plan.onclick=()=>{if(leave())preparePlan(visible().filter(approved).map(r=>r.source.linked),'语义核准题')}
 async function refresh(){
  const seq=++ticket
  clearTimeout(timer)
  try{
   const tasks=await request('states',rows.map(key))
   if(!live()||seq!==ticket)return
   const byId=new Map(tasks.map(t=>[t.key,t]))
   const was=current?.task
   for(const r of rows){
    r.task=byId.get(key(r))||null
    if(!fresh(r))picks.delete(key(r))
   }
   if(!dirty&&!saving&&(!visible().includes(current)||was?.state!==current?.task?.state||was?.attempt!==current?.task?.attempt)){
    if(!visible().includes(current))current=visible()[0]
    edit()
   }
   paint()
   if(rows.some(active))timer=setTimeout(refresh,1300)
  }catch(e){
   if(!live())return
   fail(e)
   one('.semProgress').innerHTML='<button type="button" id="semRetry">状态未刷新，重新查询</button>'
   one('#semRetry').onclick=refresh
  }
 }
 generate.onclick=()=>busy(generate,()=>authorize(selected(),refresh,live)).finally(controls)
 one('.semProgress').onclick=e=>{
  if(e.target.closest('#semUrgent'))return selectGroup('urgent')
  const b=e.target.closest('[data-cancel]')
  if(b)busy(b,async()=>{
   const n=await request('cancel',{batch:b.dataset.cancel})
   toast('已取消 '+n+' 题，正在处理的题目继续接收回执')
   await refresh()
  })
 }
 filter()
 if(rows.some(active))timer=setTimeout(refresh,1200)
}
