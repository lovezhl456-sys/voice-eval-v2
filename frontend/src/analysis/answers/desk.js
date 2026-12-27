import {app,main,$,modal,api,date,title,esc,empty,link,options,go,busy,toast} from '../../ui.js'
import {route,tabs,scopes,parts,group,merge,priority,refresh,pulse,running,resumable,candidate,unique} from './data.js'
import {control,compare,review,historyOf,capture,start} from './actions.js'
import {deck,player} from './player.js'
import {listen,listenTime,unheard} from './listen.js'
import {experiment} from './experiment.js'
import {recent as taskList,chooseRetest} from './follow-up.js'
import {content,row,header} from './detail.js'
import {queues,filterCategories,auditSample} from './queue.js'
import {batchReview} from './batch-review.js'
import {diagnostics,showCue} from './diagnosis.js'
import {markReview,positionKey,previous,remember,fitQueue,revealEntry} from './position.js'
import {readRange,keepRange,moveRange,rangeError} from './visit.js'

let release
export function leaveAnswers(){release?.();release=null}
const back=()=>link('labels','语料标注','back','ghost')
const matches=(v,q)=>!q||[v.pair.title,v.pair.group,'#'+v.pair.n,v.name,v.text?.customer.text,v.text?.assistant.text,v.other?.result.customer.text,v.other?.result.assistant.text]
 .some(x=>x?.toLowerCase().includes(q))
const sampleLimit=60
const conditions=[...queues,...tabs,...scopes]
const condition=id=>conditions.find(([k])=>k===id)
const prompt=key=>key==='summary'?'汇总选中':condition(key)?.[1]||'全部通话'
function choicesFor(scope,term=''){
 const groups=filterCategories(conditions,term)
 return [...groups].map(([name,rows])=>'<optgroup label="'+esc(name)+'">'+options(Object.fromEntries(rows.map(([k,t])=>[k,t])),scope)+'</optgroup>').join('')
}
const button=(key,text,style='secondary')=>`<button type="button" data-op="${key}" class="${style}">${text}</button>`

export async function answers(section,rev){
 try{await loadDesk(section,rev)}
 catch(err){
  if(rev!==app.revision)return
  main.innerHTML=empty('暂时无法读取复核记录',err.message,'<button id="ansRetry" type="button">重试读取</button>'+back())
  $('#ansRetry').onclick=()=>go(location.hash.slice(1))
 }
}
async function loadDesk(section,rev){
 const [wanted,variant,requested,whichPage,requestedScope,requestedSide]=(section||'').split('?')[0].split('~')
 const slot=variant||'B',alive=()=>app.revision===rev
 const [recent,available]=await Promise.all([api('timing/batches'),api('answers/available')])
 if(!alive())return
 const id=wanted||recent[0]?.id||(available.examples?'examples':'')
 if(!id){
  main.innerHTML=title('回答复核','语音在本机转写。需要 GPT 初筛时，再确认所选转写的外发范围和费用。',back())+
   empty('还没有标注回放','先从已确认的标注生成接话或等待后接话用例，再回放一次。已有报告仍可在任务列表复听。',link('labels','去语料标注','add','primary')+link('jobs','查看历史任务','jobs'))
  return
 }
 if(!/^[a-zA-Z0-9_-]{1,36}$/.test(id))throw new Error('请核对原任务编号')
 const archive=id==='examples'
 const unavailable=()=>{
  main.innerHTML=empty('回答复核范围未恢复','原对照版本或复核条件不可用，请重新选择。',link(route(id)+'~~0~all','清空筛选并查看默认版本')+back())
 }
 if(!/^[B-E]$/.test(slot))return unavailable()
 if(archive&&!available.examples){main.innerHTML=empty('未挂载只读实录','仍可在本机评测批次核对回答。',back()+link('labels/answers','本机批次'));return}
 let response
 try{response=await api(archive?'answers/examples':'answers/batch/'+id+'?candidate='+slot)}
 catch(error){
  if(!alive())return
  if(error.status===400&&slot!=='B')return unavailable()
  throw error
 }
 if(!alive())return
 const studies=archive?[response,...(response.studies||[])]:[]
 const which=archive&&requested?Math.max(0,studies.findIndex(d=>d.job.rows.some(r=>r.a?.id===requested||r.b?.id===requested))):0
 const data=studies[which]||response
 const job=archive?data.job:data
 const names=Object.fromEntries(recent.map(b=>[b.id,b.title+' · '+date(b.created)]))
 if(available.examples)names.examples='只读实录 · 原声和补测'
 names[id]??=job.title
 const count=job.rows.length,pages=archive?1:Math.ceil(count/sampleLimit)
 if(!archive&&(job.id!==id||slot!=='B'&&slot.charCodeAt(0)-65>=job.variants||
    whichPage&&(!/^\d+$/.test(whichPage)||+whichPage>=Math.max(pages,1))||
    requestedScope&&!condition(requestedScope)||requestedSide&&!['A',slot].includes(requestedSide)))return unavailable()
 const index=job.rows.findIndex(r=>r.a?.id===requested||r.b?.id===requested)
 if(requested&&index<0){
  main.innerHTML=empty('未找到指定通话','请核对批次与对照版本，原记录可能不在此复核范围。',link(route(id,slot),'回到整批复核'))
  return
 }
 const page=Math.min(Math.max(0,index>=0?Math.floor(index/sampleLimit):parseInt(whichPage,10)||0),Math.max(0,pages-1))
 const offset=pages>1?page*sampleLimit:0
 const rows=pages>1?job.rows.slice(offset,offset+sampleLimit):job.rows
 const choices=Array.from({length:pages},(_,i)=>[String(i),(i*sampleLimit+1)+'–'+Math.min(count,(i+1)*sampleLimit)+' / '+count])
 const destinations=Object.fromEntries(Array.from({length:Math.max(0,job.variants-1)},(_,i)=>[String.fromCharCode(66+i),'对照 '+String.fromCharCode(66+i)]))
 const groups=[...new Set(job.rows.map(r=>r.group).filter(Boolean))]
 const visit=readRange()
 const invalid=rangeError(visit,slot,groups,condition)
 if(invalid){
  main.innerHTML=empty('回答复核范围未恢复',invalid,link(route(id,slot)+'~~'+page+'~all','清空筛选')+back())
  return
 }
 const jump=archive?(recent.length?link(route(recent[0].id),'本机批次','jobs'):''):
  link('report/'+job.id+'/all?vs='+slot,'原报告','jobs')+(available.examples?link(route('examples'),'听实录','ear','ghost'):'')
 main.innerHTML=title('回答复核',archive?'只读实录 · 机器初筛用于选取复听片段，不能据此确认事实或通过验收。':'听实际播出的回答，核对是否切题。原判与复听意见分别保留。',back()+jump+(archive?'':button('recent','复核任务','ghost')))+
 `<div class="ansTop panel">
  <select aria-label="选择回放批次" id="ansBatch">${options(names,id)}</select>
  ${job.variants>2?`<select id="ansSlot" aria-label="对照版本">${options(destinations,slot)}</select>`:''}
  ${pages>1?`<select id="ansPage" aria-label="复核页码">${options(Object.fromEntries(choices),String(page))}</select>`:''}
  ${studies.length>1?`<select id="ansStudy" aria-label="选择实录实验">${options(Object.fromEntries(studies.map((s,i)=>[String(i),s.job.title])),String(which))}</select>`:''}
  ${groups.length?`<select id="ansGroup" aria-label="实录来源">${options({'':'全部来源',...Object.fromEntries(groups.map(g=>[g,g]))},'')}</select>`:''}
  <span id="ansTools"></span>
 </div><div id="ansBody"><p class="hint" role="status">正在核对已存音轨…</p></div>`
 $('#ansBatch').onchange=e=>go(route(e.target.value))
 if($('#ansStudy'))$('#ansStudy').onchange=e=>{
  const sample=studies[Number(e.target.value)].job.rows[0]
  go(route(id,slot,(sample.a||sample.b).id))
 }
 if(!rows.length){
  $('#ansBody').innerHTML=empty('本次没有标注用例','请选择含接话用例的回放批次。',back())
  return
 }
 const ids=[...new Set(rows.flatMap(r=>[r.a?.id,r.b?.id]).filter(Boolean))]
 const scans=archive?data.scans:(await parts(ids,24,(chunk,i)=>{
  $('#ansBody p').textContent='核对原声指纹与声道　'+i+' / '+ids.length+' 通'
  return api('answers/scan',chunk)
 },alive)).flat()
 if(!alive())return
 const pairs=group({...job,rows},slot,scans)
 for(const pair of pairs)pair.n+=offset
 const calls=pairs.flatMap(p=>p.versions)
 if(archive)merge(calls,data)
 else await refresh(calls,alive)
 if(!alive())return
 const desk={job,slot,visit,pairs,calls,archive,available,alive,requested,partial:pages>1,reviewer:'',page,requestedScope:visit?'':requestedScope,requestedSide,loaded:rows.length,context:data.context||'',proof:archive?data.proof:null,
  memory:positionKey(id,slot,archive?'study'+which:page)}
 release=mount(desk)
 if(desk.proof&&whichPage==='result')experiment(desk)
}

function mount(desk){
 const {job,slot,pairs,calls,archive,available,alive,requested,partial}=desk
 const multi=job.variants>1||pairs.some(p=>p.versions.length>1)
 const metrics=archive?[...tabs.slice(0,-1),['conflict','初筛有分歧',v=>v.conflict]]:tabs
 const prior=previous(desk.memory)
 let saved=desk.visit||(!desk.requestedScope&&prior&&(!requested||requested===prior.id)&&calls.some(v=>v.id===prior.id)?prior:null)
 const initial=calls.find(v=>v.id===(requested||saved?.id))
 let lastId=initial?.id||calls[0]?.id
 // 重开时保留搜索命中的通话集合，不能因为丢失关键词把待处理范围扩大到整页。
 let recovered=saved&&!saved.query&&(Array.isArray(saved.matchIds)||saved.searched)?new Set(saved.matchIds||[]):null
 let entering=true
 let current=initial,scope=initial&&!initial.scan.required||!calls.some(v=>v.scan.required)?'all':'required'
 let shown=[],matching=new Set(),visible=[],timer,polling=false,revision=0,failed=false,detailKey='',delay=1200
 const rank=p=>Math.max(...p.versions.map(priority))
 const sort=()=>pairs.sort((a,b)=>order.value==='original'?a.n-b.n:rank(b)-rank(a)||a.n-b.n)
 $('#ansBody').innerHTML=`<div class="reviewQueues" aria-label="工作队列">
  ${queues.map(([key,name,,note])=>'<button type="button" data-queue="'+key+'" title="'+esc(note)+'">'+name+' <b></b></button>').join('')}
  <span class="small" id="ansRange"></span>
  ${partial?button('cross','跨页汇总','ghost'):''}
  <button type="button" id="queueFold" aria-expanded="true" aria-controls="reviewQueue">收起清单</button>
 </div>
 <div class="ansStats"  aria-label="按通话筛选">
  ${metrics.map(([key,name])=>`<button data-filter="${key}" type="button"><span>${name}</span><b></b></button>`).join('')}
 </div>
 <div class="ansFocus" role="group" aria-label="优先复听">
  ${multi?'<button type="button" class="text" data-quick="reviewPair" title="一侧时序异常、内容有疑点或证据不完备，保留同题两侧">疑点题对听 <b>0</b></button>':''}
  ${[['regressed','新增退步'],['contentLoss','内容退步线索'],['partial','漏条件'],['timelyGeneric','按时但泛答'],['withdrawnSilent','撤回未接'],['checkTask','核对题意'],['contentPending','内容待核']].map(([k,t])=>`<button type="button" class="text" data-quick="${k}">${t} <b>0</b></button>`).join('')}
  <select id="ansOrder" aria-label="清单排序"><option value="priority">疑点优先</option><option value="original">原题顺序</option></select>
  <button type="button" class="text" data-op="clearScope">清除筛选</button>
 </div>
 <div id="ansNotice" role="status"></div>
 <div class="ansWork">
 <section class="panel ansQueue" id="reviewQueue"><div class="ansSearch">
  <input type="search" id="ansSearch" placeholder="搜题名、编号或转写" aria-label="搜题名、编号或转写">
  ${multi?`<select aria-label="筛选版本" id="ansSide">${options({'':'两版',A:'A 版',[slot]:slot+' 版'},'')}</select>`:''}
 </div>
 <div class="ansFilterSearch"><input id="ansFindScope" type="search" aria-label="搜索筛选条件" placeholder="搜筛选条件，如空白、退步" autocomplete="off"><span class="small" id="ansFound"></span></div>
 <div class="ansSort"><select id="ansScope" aria-label="回答复核筛选">${choicesFor(scope)}</select>
 <span class="small" id="ansCount"></span></div>
 <div id="ansChips" aria-label="生效条件"></div><div id="ansList" role="group" aria-label="回答清单"></div>
 <div class="ansKeys small">↑ ↓ 选题　← → 换版本　空格 播放或暂停</div></section>
 <section class="panel ansMain" aria-label="本题回答对照">
  <div class="reviewSticky"><div id="ansHead"></div>
  <div id="ansNav" class="buttons">
   ${button('prevPair','上一题','text')}${button('nextPair','下一题','text')}
   <span class="small" id="ansSideInfo"></span>
   <button id="reviewEvidence" aria-controls="ansEvidence" aria-expanded="false" type="button">判据与事件</button>
   ${archive?'':'<button type="button" data-op="opinion" class="primary">复听意见</button>'}
  </div>${deck}</div><div id="ansDetail"></div>
 </section>
 <aside id="ansEvidence" class="panel" tabindex="-1" aria-label="判据与事件"></aside></div>`
 const list=$('#ansList'),detail=$('#ansDetail'),head=$('#ansHead'),query=$('#ansSearch'),filter=$('#ansScope')
 const side=$('#ansSide'),groupFilter=$('#ansGroup'),tools=$('#ansTools'),notice=$('#ansNotice'),play=player($('.ansDeck'),archive,true)
 const lifetime=new AbortController(),signal=lifetime.signal
 const order=$('#ansOrder'),evidence=$('#ansEvidence'),evidenceBtn=$('#reviewEvidence')
 const work=$('.ansWork'),fold=$('#queueFold'),findScope=$('#ansFindScope')
 const showList=open=>{
  work.classList.toggle('queueClosed',!open)
  fold.setAttribute('aria-expanded',String(open));fold.textContent=open?'收起清单':'展开清单'
 }
 let beforeDrawer=true
 const drawer=open=>{
  if(open)beforeDrawer=!work.classList.contains('queueClosed')
  work.classList.toggle('inspectOpen',open)
  evidenceBtn.setAttribute('aria-expanded',String(open))
  if(open&&innerWidth<1640)showList(false)
  if(!open)showList(beforeDrawer)
  ;(open?evidence:evidenceBtn).focus({preventScroll:true})
 }
 evidenceBtn.onclick=()=>drawer(!work.classList.contains('inspectOpen'))
 fold.onclick=()=>{
  if(work.classList.contains('inspectOpen')){drawer(false);showList(true)}
  else showList(work.classList.contains('queueClosed'))
 }
 desk.playhead=v=>v===current?play.position().ms:null
 function updateOptions(){
  const text=findScope.value.trim()
  filter.innerHTML=choicesFor(scope,text)
  if(scope==='summary')filter.add(new Option('汇总选中 · '+pin.size+' 通','summary'))
  const count=filter.options.length
  $('#ansFound').textContent=text?count+' 项':''
  if(![...filter.options].some(o=>o.value===scope))filter.prepend(new Option('当前 · '+prompt(scope),scope))
  filter.value=scope
 }
 findScope.oninput=updateOptions
 findScope.onkeydown=e=>{
  if(e.key==='Enter'){
   e.preventDefault()
   const option=filter.querySelector('optgroup option')
   if(option){scope=option.value;findScope.value='';updateOptions();change();filter.focus()}
  }
 }
 const releaseFit=fitQueue(main,list)
 // 从汇总数字进入时只保留当时实际计入的通话。重新按一般条件筛选会混入未勾选的另一版。
 const pin=new Set()
 function setPin(ids){
  pin.clear()
  const selected=new Set(ids)
  for(const v of calls)if(selected.has(v.id))pin.add(v.id)
  filter.querySelector('[value=summary]')?.remove()
  if(pin.size)filter.add(new Option('汇总选中 · '+pin.size+' 通','summary'))
 }
 if(saved){
  if(condition(saved.scope))scope=saved.scope
  if(saved.scope==='summary'&&Array.isArray(saved.pin)){
   setPin(saved.pin)
   if(pin.size)scope='summary'
  }
  for(const [select,value] of [[side,saved.side],[groupFilter,saved.group],[order,saved.order]]){
   if(select&&[...select.options].some(o=>o.value===value))select.value=value
  }
  query.value=saved.query
 }
 if(desk.requestedScope){
  scope=condition(desk.requestedScope)?desk.requestedScope:'all'
  if(side&&['A',slot].includes(desk.requestedSide))side.value=desk.requestedSide
 }
 const filters=()=>({query:query.value,scope,side:side?.value,group:groupFilter?.value,order:order.value})
 function move(dest){
  if(!alive())return
  moveRange(dest,{...filters(),missing:!!recovered})
 }
 if($('#ansSlot'))$('#ansSlot').onchange=e=>move(route(job.id,e.target.value)+'~~'+desk.page)
 if($('#ansPage'))$('#ansPage').onchange=e=>move(route(job.id,slot)+'~~'+e.target.value)
 desk.locate=item=>move(route(job.id,slot,item.id))
 const storePosition=()=>{
  if(!lastId)return
  const q=query.value.trim().toLowerCase()
  const matchIds=recovered?[...recovered]:q?calls.filter(v=>matches(v,q)).map(v=>v.id):undefined
  if(!archive&&current)markReview(job.id,slot,current.id,desk.page,scope,side?.value)
  const saved={id:current?.id||lastId,...filters(),matchIds,top:list.scrollTop,
   pin:scope==='summary'?[...pin]:undefined,...(current?play.position():{})}
  remember(desk.memory,saved)
  if(alive()&&!archive){
   const destination=current?'#'+route(job.id,slot,current.id):''
   keepRange(saved,partial||job.variants>2||!!matchIds||scope==='summary',destination)
  }
 }
 window.addEventListener('pagehide',storePosition,{signal})
 function buttons(){
  const tasks=unique(visible).flatMap(v=>v.tasks),usable=visible.filter(v=>v.scan.ready)
  const resumptions=tasks.filter(resumable),active=tasks.filter(running)
  const extend=new Set(visible.filter(candidate).map(v=>v.scan.sample))
  const again=new Set(visible.filter(v=>v.scan.required).map(v=>v.pair.sample))
  const sample=scope==='restQueue'&&visible.some(v=>v.scan.evidence&&v.scan.required&&!v.human)?button('spot','随机抽听至多 5 题次','ghost'):''
  const summary=sample+(visible.some(unheard)?button('listen','只听原声'):'')+(visible.length?button('summary','汇总与导出'):'')+
   (!archive&&again.size?button('retest','复测选题 '+again.size,'ghost'):'')
  const actions=archive?(desk.proof?button('result','实测结果','primary'):'')+summary:button('refresh','刷新','ghost')+summary+
   (active.length?button('pause','暂停 '+active.length):'')+
   (resumptions.length?button('resume','继续 / 重试 '+resumptions.length):'')+
   (extend.size&&extend.size<=200?button('extend','延长收音','ghost'):'')+
   (available.speech&&usable.length?button('start','转写与复核 '+usable.length+' 通','primary'):'')
  if(tools.dataset.buttons!==actions){tools.innerHTML=actions;tools.dataset.buttons=actions}
  const pending=calls.flatMap(v=>v.tasks).filter(running)
  let message=failed?'进度暂时不可用。已保留当前录音，稍后自动重试。':
   pending.length?'正在处理 · '+pending.length+' 项排队或执行中 · 已转写 '+pending.filter(t=>t.result).length+' 项。切页后任务继续。':
   !archive&&!available.speech?'本机转写未启用，可以按原声完成人工复核。':
   !archive&&!available.judge?'未启用内容核对，可以转写双方并按原声复核。':''
  if(archive&&desk.context)message=desk.context
  if(scope==='waitReported'||scope==='waitUnreported'){
   message='只按网关保存的续说和整句复核事件筛选。记录可能不完整，是否回应了后半句还要听原声。 '+message
  }
  if(scope==='reviewPair'||scope==='spotCheck'){
   const why=scope==='reviewPair'?'按整题查时序、内容疑点和缺失证据。':'其余应答题仍需抽查，初筛不算人工通过。'
   message=[why,side?.value||recovered||query.value.trim()?'只包含当前筛选命中的通话。':'',listenTime(visible),message].filter(Boolean).join(' ')
  }
  if(!calls.some(v=>v.scan.required))message='当前范围没有要求接话的题。可去时序复核，选择等待题补测续说后的接话。'
  const queue=queues.find(([key])=>key===scope)
  if(queue)message=queue[3]+' '+listenTime(visible)+' '+message
  if(scope==='restQueue')message+=' 抽听按本页未审题次的类型和来源分组，选定后固定本次范围。'
  if(side?.value)message='仅统计 '+side.value+' 版，另一版仅供对照。 '+message
  if(recovered)message='已保留上次搜索结果，未保存关键词。输入新词或清除筛选可重新查看。'+(message?' '+message:'')
  notice.hidden=!message
  if(notice.dataset.message){message=notice.dataset.message;notice.hidden=false}
  if(notice.textContent!==message)notice.textContent=message
 }
 function drawDetail(playNow=false,auto=false){
  if(!current){
   if(work.classList.contains('inspectOpen'))drawer(false)
   play.show(null);head.innerHTML='';evidence.innerHTML='';detailKey=''
   $('#ansNav').hidden=true
   storePosition()
   detail.innerHTML=empty(notice.dataset.message?'指定通话未命中':'没有符合条件的通话','可调整关键词、来源、版本或筛选条件。',button('reset','清除筛选'))
   return
  }
  const v=current
  $('#ansNav').hidden=false
  const n=shown.indexOf(v.pair)
  $('[data-op=prevPair]').disabled=n<=0
  $('[data-op=nextPair]').disabled=n>=shown.length-1
  $('#ansSideInfo').textContent=(n+1)+' / '+shown.length+' · '+v.side+' 版'+(!matching.has(v)?'（仅供对照）':'')
  if(!archive)$('[data-op=opinion]').disabled=!v.scan.evidence
  lastId=v.id
  play.show(v,playNow,saved)
  const key=JSON.stringify([v.id,v.pair.versions.map(w=>[w.tasks.map(t=>[t.id,t.version,t.state,t.notice]),w.reviews[0]?.version])])
  if(detailKey!==key){
   const open=auto?[...detail.querySelectorAll('details[open]')].map(d=>d.dataset.extra):[]
   const focus=auto&&detail.contains(document.activeElement)?document.activeElement.dataset.op:''
   detailKey=key
   head.innerHTML=header(v,archive,job.id,slot)
   detail.innerHTML=content(v,archive,available.speech)
   evidence.innerHTML='<button class="text" type="button" data-dismiss>关闭详情</button>'+diagnostics(v,archive)
   if(multi&&v.pair.versions.length===1){
    const missing=document.createElement('p')
    missing.className='small ansMissingSide'
    missing.textContent=(v.side==='A'?slot:'A')+' 版无对应通话'
    detail.querySelector('.ansSides').append(missing)
   }
   for(const d of detail.querySelectorAll('[data-extra]'))if(open.includes(d.dataset.extra))d.open=true
   if(focus)detail.querySelector('[data-op="'+focus+'"]')?.focus({preventScroll:true})
  }
  const hash='#'+route(job.id,slot,v.id)
  if(archive&&location.hash!==hash&&alive())history.replaceState(history.state,'',hash)
  storePosition()
 }
 function select(v,playNow=false,focus=false){
  if(notice.dataset.message){delete notice.dataset.message;buttons()}
  current=v
  list.querySelector('.isOpen')?.classList.remove('isOpen')
  list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false')
  const active=list.querySelector('[data-take="'+v.id+'"]')
  active?.setAttribute('aria-pressed','true')
  active?.closest('.ansEntry').classList.add('isOpen')
  if(focus&&!work.classList.contains('queueClosed'))active?.focus({preventScroll:true})
  else if(focus)fold.focus({preventScroll:true})
  revealEntry(list,active)
  drawDetail(playNow)
  if(head.getBoundingClientRect().top<0)head.scrollIntoView({block:'start'})
 }
 function preferred(p){return p.versions.filter(v=>matching.has(v)).sort((a,b)=>priority(b)-priority(a))[0]}
 function draw(auto=false){
  const q=query.value.trim().toLowerCase()
  const base=calls.filter(v=>(!side?.value||side.value===v.side)&&(!groupFilter?.value||v.pair.group===groupFilter.value)&&
   (recovered?recovered.has(v.id):matches(v,q)))
  const match=scope==='summary'?v=>pin.has(v.id):condition(scope)[2]
  for(const b of main.querySelectorAll('[data-queue]')){
   b.setAttribute('aria-pressed',String(scope===b.dataset.queue))
   b.querySelector('b').textContent=new Set(base.filter(condition(b.dataset.queue)[2]).map(v=>v.pair.n)).size
  }
  $('#ansRange').textContent=(partial?'本页 '+desk.loaded+' / 全批 ':'本批 ')+job.rows.length+' 题次'
  const chip=(key,name)=>'<button type="button" data-unset="'+key+'" aria-label="清除'+esc(name)+'">'+esc(name)+' ×</button>'
  $('#ansChips').innerHTML=(scope==='all'?'':chip('scope',prompt(scope)))+
   (side?.value?chip('side',side.value+' 版'):'')+(query.value||recovered?chip('search','搜索'):'')+
   (groupFilter?.value?chip('group',groupFilter.value):'')
  if(findScope.value)updateOptions()
  visible=base.filter(match);matching=new Set(visible)
  shown=pairs.filter(p=>p.versions.some(v=>matching.has(v)))
  for(const tab of main.querySelectorAll('[data-quick]')){
   const match=scopes.find(([name])=>name===tab.dataset.quick)[2]
   const count=base.filter(match).length
   tab.querySelector('b').textContent=count
   tab.setAttribute('aria-pressed',String(scope===tab.dataset.quick))
   tab.disabled=!count&&scope!==tab.dataset.quick
  }
  for(const [key,,predicate] of metrics){
   const tab=$('[data-filter="'+key+'"]')
   tab.setAttribute('aria-pressed',String(scope===key))
   tab.querySelector('b').textContent=base.filter(predicate).length
  }
  filter.value=scope
  $('#ansCount').textContent=(partial?'本页 ':'')+shown.length+' 题次 · '+visible.length+' 通'
  const old=current
  if(entering&&desk.requestedScope&&initial&&!shown.includes(initial.pair)){
   current=null
   notice.dataset.message='指定通话未命中当前条件。请清除筛选后查看指定通话。'
  }else if(!current||!matching.has(current)&&!((auto||saved||entering&&current.id===requested)&&shown.includes(current.pair)))current=shown.length?preferred(shown[0]):null
  entering=false
  const top=list.scrollTop,focused=list.contains(document.activeElement)?document.activeElement.dataset:{}
  list.innerHTML=shown.map(p=>row(p,current,matching)).join('')||'<p class="small">无匹配通话</p>'
  list.scrollTop=saved?.top??top
  const active=list.querySelector('[aria-pressed="true"]')
  if(active&&(!auto||old!==current))revealEntry(list,active)
  if(focused.take||focused.row){
   const prev=list.querySelector(focused.take?'[data-take="'+focused.take+'"]':'[data-row="'+focused.row+'"]')
   ;(prev||active||query).focus({preventScroll:true})
  }
  buttons();drawDetail(false,auto&&old===current);saved=null
 }
 function schedule(immediate=false){
  clearTimeout(timer)
  if(archive||!alive()||document.hidden||!calls.some(v=>v.tasks.some(running)))return
  timer=setTimeout(async()=>{
   if(!alive()||document.hidden)return
   if(modal.open||polling){schedule();return}
   const ticket=revision
   polling=true
   try{
    const changed=await pulse(calls,()=>alive()&&ticket===revision)
    if(alive()&&ticket===revision){
     delay=changed?1200:Math.min(4800,delay*2)
     if(failed||changed){failed=false;draw(true)}
    }
   }catch{if(alive()){failed=true;buttons()}}
   finally{polling=false;schedule()}
  },immediate?0:failed?5000:delay)
 }
 document.addEventListener('visibilitychange',()=>schedule(true),{signal})
 desk.reload=async(subset=calls)=>{
  const ticket=++revision
  await refresh(subset,()=>alive()&&ticket===revision)
  if(!alive()||ticket!==revision)return
  failed=false;delay=1200;draw(true);schedule()
 }
 function remaining(v){
  const seq=shown.flatMap(p=>p.versions.filter(w=>matching.has(w)&&w.scan.evidence))
  const at=seq.indexOf(v)
  return [...seq.slice(at+1),...seq.slice(0,Math.max(0,at))].find(w=>!w.human)
 }
 desk.hasNext=v=>!!remaining(v)
 desk.next=v=>{
  const other=remaining(v)
  if(other)select(other,false,true)
  else toast('本次筛选已复听完毕')
 }
 function change(){
  if(notice.dataset.message){current=initial;delete notice.dataset.message}
  if(findScope.value){findScope.value='';updateOptions()}
  sort();draw()
 }
 desk.filterTo=items=>{
  setPin(items.map(v=>v.id))
  scope='summary';current=items[0];change()
  if(current)select(current,false,true)
 }
 desk.focus=v=>{
  if(!matching.has(v)){
   query.value='';recovered=null;scope='required'
   if(groupFilter)groupFilter.value=''
   if(side)side.value=''
   current=v;change()
  }
  select(v,false,true)
 }
 query.oninput=()=>{recovered=null;change()}
 order.onchange=change
 filter.onchange=()=>{scope=filter.value;change()}
 if(side)side.onchange=change
 if(groupFilter)groupFilter.onchange=change
 // 导出与复测按屏幕题次顺序取命中的通话，不改变后台处理队列的顺序。
 const ordered=()=>shown.flatMap(p=>p.versions.filter(v=>matching.has(v)))
 function operate(cmd){
  const [op,version]=cmd.split('-')
  const take=current?.pair.versions.find(v=>v.side===version)
  switch(op){
   case 'spot':{
    const sample=auditSample(visible)
    if(sample.length)desk.filterTo(sample)
    else toast('本页暂无可抽听的通话')
    return
   }
   case 'prevPair':case 'nextPair':{
    const next=shown[shown.indexOf(current?.pair)+(op==='prevPair'?-1:1)]
    if(next)select(preferred(next),false,true)
    return
   }
   case 'opinion':
    if(!archive&&current?.scan.evidence){
     if(play.playing())play.toggle()
     return review(current,desk)
    }
    return
   case 'cross':{
    const q=query.value.trim().toLowerCase(),which=side?.value,source=groupFilter?.value
    if(play.playing())play.toggle()
    const limited=scope==='summary'||!!recovered
    const predicate=limited?(()=>true):condition(scope)[2]
    const ids=new Set(visible.map(v=>v.id))
    const test=limited?v=>ids.has(v.id):v=>(!which||v.side===which)&&(!source||source===v.pair.group)&&matches(v,q)&&predicate(v)
    return batchReview(desk,test,[prompt(scope),which?which+' 版':'',source?'限定来源':'',q?'含关键词':'',
     limited?'仅上次选中记录，不能扩大至其他页':'对全部题次应用上述条件'].filter(Boolean).join(' · '))
   }
   case 'summary':return compare(ordered(),desk)
   case 'retest':if(!archive)return chooseRetest(ordered(),job);return
   case 'result':
    if(play.playing())play.toggle()
    if(desk.proof)return experiment(desk)
    return
   case 'listen':
    if(play.playing())play.toggle()
    return listen(visible,desk)
   case 'counterpart':{
    const opposite=calls.find(v=>v.id===current.counterpart)
    if(!opposite)return
    desk.focus(opposite)
    return
   }
   case 'clearScope':
   case 'reset':query.value='';recovered=null;if(side)side.value='';if(groupFilter)groupFilter.value='';setPin([]);scope='all';change();return
   case 'history':return historyOf(take)
   case 'cue':
    if(!archive&&take?.human?.checklist?.cueMs!=null){select(take);play.jump('cue')}
    return
  }
  if(archive)return
  switch(op){
   case 'recent':return taskList(desk)
   case 'refresh':return desk.reload().then(()=>{change();toast('已更新复核记录')})
   case 'review':if(play.playing())play.toggle()
    return review(take,desk)
   case 'start':return start(visible,desk)
   case 'check':return start(current.pair.versions.filter(w=>!w.tasks.some(running)),desk)
   case 'pause':case 'resume':return control((take?[take]:visible).flatMap(v=>v.tasks),op,desk)
   case 'extend':return capture(visible)
   case 'capture':return capture(current.pair.versions)
  }
 }
 main.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b||b.disabled)return
  const d=b.dataset
  if(d.dismiss!=null)drawer(false)
  else if(d.event!=null&&current)showCue(evidence,b,current,play)
  else if(d.unset){
   if(d.unset==='scope'){scope='all';setPin([])}
   if(d.unset==='search'){query.value='';recovered=null}
   if(d.unset==='group')groupFilter.value=''
   if(d.unset==='side')side.value=''
   change();filter.focus()
  }
  else if(d.queue){scope=d.queue;change()}
  else if(d.quick){scope=scope===d.quick?'required':d.quick;change()}
  else if(d.filter){scope=d.filter;change()}
  else if(d.row){const p=shown.find(p=>p.n===+d.row);if(p)select(preferred(p))}
  else if(d.take){const v=calls.find(v=>v.id===d.take);if(v)select(v)}
  else if(d.version&&current){const v=current.pair.versions.find(v=>v.side===d.version);if(v)select(v,true)}
  else if(d.op)busy(b,()=>operate(d.op))
 },{signal})
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!modal.open&&work.classList.contains('inspectOpen')){e.preventDefault();drawer(false);return}
  if(modal.open||!current||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.defaultPrevented||
      e.target.closest('input,select,textarea,audio,[contenteditable],dialog'))return
  const n=shown.indexOf(current.pair)
  if(['ArrowUp','ArrowDown'].includes(e.key)){
   const p=shown[n+(e.key==='ArrowUp'?-1:1)];e.preventDefault()
   if(p)select(preferred(p),false,true)
  }else if(['ArrowLeft','ArrowRight'].includes(e.key)&&current.pair.versions.length===2){
   e.preventDefault()
   const next=current.pair.versions[e.key==='ArrowLeft'?0:1]
   if(next!==current)select(next,play.playing(),true)
  }else if(e.code==='Space'&&!e.target.closest('button:not([data-take]),a,summary')){
   e.preventDefault();play.toggle()
  }
 },{signal})
 const returning=!!saved&&requested===saved.id
 change();schedule()
 if(returning)requestAnimationFrame(()=>{
  if(alive()&&!modal.open&&[main,document.body].includes(document.activeElement))
   (list.querySelector('[aria-pressed="true"]')||query).focus({preventScroll:true})
 })
 return ()=>{storePosition();revision++;clearTimeout(timer);lifetime.abort();releaseFit();play.stop()}
}
