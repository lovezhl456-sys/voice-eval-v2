import {app,main,$,modal,api,date,title,esc,empty,link,options,go,busy,toast} from '../../ui.js'
import {route,tabs,scopes,parts,group,merge,priority,refresh,pulse,running,resumable,candidate,unique} from './data.js'
import {control,compare,review,historyOf,capture,start} from './actions.js'
import {deck,player} from './player.js'
import {listen,unheard} from './listen.js'
import {experiment} from './experiment.js'
import {recent as taskList} from './follow-up.js'
import {content,row,header} from './detail.js'

let release
export function leaveAnswers(){release?.();release=null}
const back=()=>link('labels','语料标注','back','ghost')
const matches=(v,q)=>!q||[v.pair.title,v.pair.group,'#'+v.pair.n,v.name,v.text?.customer.text,v.text?.assistant.text,v.other?.result.customer.text,v.other?.result.assistant.text]
 .some(x=>x?.toLowerCase().includes(q))
const sampleLimit=60
const button=(key,text,style='secondary')=>`<button type="button" data-op="${key}" class="${style}">${text}</button>`

export async function answers(section,rev){
 const [wanted,variant,requested,whichPage]=(section||'').split('~')
 const slot=/^[B-E]$/.test(variant)?variant:'B',alive=()=>app.revision===rev
 const [recent,available]=await Promise.all([api('timing/batches'),api('answers/available')])
 if(!alive())return
 const id=wanted||recent[0]?.id||(available.examples?'examples':'')
 if(!id){
  main.innerHTML=empty('还没有标注回放','从已确认的标注生成接话题，或选择等待后接话，完成一次回放再来核对。',back())
  return
 }
 if(!/^[a-zA-Z0-9_-]{1,36}$/.test(id))throw new Error('请核对原任务编号')
 const archive=id==='examples'
 if(archive&&!available.examples){main.innerHTML=empty('未挂载只读实录','仍可在本机评测批次核对回答。',back()+link('labels/answers','本机批次'));return}
 const response=await api(archive?'answers/examples':'answers/batch/'+id+'?candidate='+slot)
 if(!alive())return
 const studies=archive?[response,...(response.studies||[])]:[]
 const which=archive&&requested?Math.max(0,studies.findIndex(d=>d.job.rows.some(r=>r.a?.id===requested||r.b?.id===requested))):0
 const data=studies[which]||response
 const job=archive?data.job:data
 const names=Object.fromEntries(recent.map(b=>[b.id,b.title+' · '+date(b.created)]))
 if(available.examples)names.examples='只读实录 · 原声和补测'
 names[id]??=job.title
 const count=job.rows.length,pages=archive?1:Math.ceil(count/sampleLimit)
 const index=job.rows.findIndex(r=>r.a?.id===requested||r.b?.id===requested)
 const page=Math.min(Math.max(0,index>=0?Math.floor(index/sampleLimit):parseInt(whichPage,10)||0),Math.max(0,pages-1))
 const offset=pages>1?page*sampleLimit:0
 const rows=pages>1?job.rows.slice(offset,offset+sampleLimit):job.rows
 const choices=Array.from({length:pages},(_,i)=>[String(i),(i*sampleLimit+1)+'–'+Math.min(count,(i+1)*sampleLimit)+' / '+count])
 const destinations=Object.fromEntries(Array.from({length:Math.max(0,job.variants-1)},(_,i)=>[String.fromCharCode(66+i),'对照 '+String.fromCharCode(66+i)]))
 const groups=[...new Set(rows.map(r=>r.group).filter(Boolean))]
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
 if($('#ansSlot'))$('#ansSlot').onchange=e=>go(route(id,e.target.value))
 if($('#ansPage'))$('#ansPage').onchange=e=>go(route(id,slot)+'~~'+e.target.value)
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
 const desk={job,slot,pairs,calls,archive,available,alive,requested,partial:pages>1,reviewer:'',context:data.context||'',proof:archive?data.proof:null}
 release=mount(desk)
 if(desk.proof&&whichPage==='result')experiment(desk)
}

function mount(desk){
 const {job,slot,pairs,calls,archive,available,alive,requested,partial}=desk
 const multi=pairs.some(p=>p.versions.length>1)
 const metrics=archive?[...tabs.slice(0,-1),['conflict','初筛有分歧',v=>v.conflict]]:tabs
 const initial=calls.find(v=>v.id===requested)
 let current=initial,scope=initial&&!initial.scan.required||!calls.some(v=>v.scan.required)?'all':'required'
 let shown=[],matching=new Set(),visible=[],timer,polling=false,revision=0,failed=false,detailKey='',delay=1200
 const rank=p=>Math.max(...p.versions.map(priority))
 const sort=()=>pairs.sort((a,b)=>rank(b)-rank(a)||a.n-b.n)
 sort()
 $('#ansBody').innerHTML=`<div class="ansStats" aria-label="按通话筛选">
  ${metrics.map(([key,name])=>`<button data-filter="${key}" type="button"><span>${name}</span><b></b></button>`).join('')}
 </div>
 <div id="ansNotice" role="status"></div>
 <div class="ansWork">
 <section class="panel ansQueue"><div class="ansSearch">
  <input type="search" id="ansSearch" placeholder="搜题名、编号或转写" aria-label="搜题名、编号或转写">
  ${multi?`<select aria-label="筛选版本" id="ansSide">${options({'':'两版',A:'A 版',[slot]:slot+' 版'},'')}</select>`:''}
 </div>
 <div class="ansSort"><select id="ansScope" aria-label="回答复核筛选">${options(Object.fromEntries([...tabs,...scopes].map(([k,name])=>[k,name])),scope)}</select>
 <span class="small" id="ansCount"></span></div>
 <div id="ansList" role="group" aria-label="回答清单"></div>
 <div class="ansKeys small">↑ ↓ 选题　← → 换版本　空格 播放或暂停</div></section>
 <section class="panel ansMain" aria-label="本题回答对照">
  <div id="ansHead"></div>${deck}<div id="ansDetail"></div>
 </section></div>`
 const list=$('#ansList'),detail=$('#ansDetail'),head=$('#ansHead'),query=$('#ansSearch'),filter=$('#ansScope')
 const side=$('#ansSide'),groupFilter=$('#ansGroup'),tools=$('#ansTools'),notice=$('#ansNotice'),play=player($('.ansDeck'),archive,true)
 const lifetime=new AbortController(),signal=lifetime.signal
 function buttons(){
  const tasks=unique(visible).flatMap(v=>v.tasks),usable=visible.filter(v=>v.scan.ready)
  const resumptions=tasks.filter(resumable),active=tasks.filter(running)
  const extend=new Set(visible.filter(candidate).map(v=>v.scan.sample))
  const summary=(visible.some(unheard)?button('listen','只听原声'):'')+(visible.length?button('summary','汇总与导出'):'')
  const actions=archive?(desk.proof?button('result','实测结果','primary'):'')+summary:button('refresh','刷新','ghost')+summary+
   (active.length?button('pause','暂停 '+active.length):'')+
   (resumptions.length?button('resume','继续 / 重试 '+resumptions.length):'')+
   (extend.size&&extend.size<=200?button('extend','延长收音','ghost'):'')+
   (available.speech&&usable.length?button('start','本机核对 '+usable.length+' 通','primary'):'')
  if(tools.dataset.buttons!==actions){tools.innerHTML=actions;tools.dataset.buttons=actions}
  const pending=calls.flatMap(v=>v.tasks).filter(running)
  let message=failed?'进度暂时不可用。已保留当前录音，稍后自动重试。':
   pending.length?'正在本机处理 · '+pending.length+' 项排队或执行中 · 已转写 '+pending.filter(t=>t.result).length+' 项。切页后任务继续。':
   !archive&&!available.speech?'本机转写未启用，可以按原声完成人工复核。':
   !archive&&!available.judge?'未启用内容核对，可以转写双方并按原声复核。':''
  if(archive&&desk.context)message=desk.context
  if(!calls.some(v=>v.scan.required))message='当前范围没有要求接话的题。可去时序复核，选择等待题补测续说后的接话。'
  notice.hidden=!message
  if(notice.textContent!==message)notice.textContent=message
 }
 function drawDetail(playNow=false,auto=false){
  if(!current){
   play.show(null);head.innerHTML='';detailKey=''
   detail.innerHTML=empty('没有符合条件的通话','可调整关键词、来源、版本或筛选条件。',button('reset','清除筛选'))
   return
  }
  const v=current
  play.show(v,playNow)
  const key=JSON.stringify([v.id,v.pair.versions.map(w=>[w.tasks.map(t=>[t.id,t.version,t.state,t.notice]),w.reviews[0]?.version])])
  if(detailKey!==key){
   const open=auto?[...detail.querySelectorAll('details[open]')].map(d=>d.dataset.extra):[]
   const focus=auto&&detail.contains(document.activeElement)?document.activeElement.dataset.op:''
   detailKey=key
   head.innerHTML=header(v,archive,job.id,slot)
   detail.innerHTML=content(v,archive,available.speech)
   for(const d of detail.querySelectorAll('[data-extra]'))if(open.includes(d.dataset.extra))d.open=true
   if(focus)detail.querySelector('[data-op="'+focus+'"]')?.focus({preventScroll:true})
  }
  const hash='#'+route(job.id,slot,v.id)
  if(location.hash!==hash&&alive())history.replaceState(history.state,'',hash)
 }
 function select(v,playNow=false,focus=false){
  current=v
  list.querySelector('.isOpen')?.classList.remove('isOpen')
  list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false')
  const active=list.querySelector('[data-take="'+v.id+'"]')
  active?.setAttribute('aria-pressed','true')
  active?.closest('.ansEntry').classList.add('isOpen')
  if(focus)active?.focus({preventScroll:true})
  if(active)reveal(active)
  drawDetail(playNow)
 }
 function reveal(node){
  const item=node.closest('.ansEntry')
  if(!item)return
  const top=item.getBoundingClientRect().top-list.getBoundingClientRect().top
  if(top<0)list.scrollTop+=top
  else if(top+item.offsetHeight>list.clientHeight)list.scrollTop+=top+item.offsetHeight-list.clientHeight
 }
 function preferred(p){return p.versions.filter(v=>matching.has(v)).sort((a,b)=>priority(b)-priority(a))[0]}
 function draw(auto=false){
  const q=query.value.trim().toLowerCase()
  const base=calls.filter(v=>(!side?.value||side.value===v.side)&&(!groupFilter?.value||v.pair.group===groupFilter.value)&&matches(v,q))
  const match=[...tabs,...scopes].find(([key])=>key===scope)[2]
  visible=base.filter(match);matching=new Set(visible)
  shown=pairs.filter(p=>p.versions.some(v=>matching.has(v)))
  for(const [key,,predicate] of metrics){
   const tab=$('[data-filter="'+key+'"]')
   tab.setAttribute('aria-pressed',String(scope===key))
   tab.querySelector('b').textContent=base.filter(predicate).length
  }
  filter.value=scope
  $('#ansCount').textContent=(partial?'本页 ':'')+shown.length+' 题次 · '+visible.length+' 通'
  const old=current
  if(!current||!matching.has(current)&&!(auto&&shown.includes(current.pair)))current=shown.length?preferred(shown[0]):null
  const top=list.scrollTop,focused=list.contains(document.activeElement)?document.activeElement.dataset:{}
  list.innerHTML=shown.map(p=>row(p,current,matching)).join('')||'<p class="small">无匹配通话</p>'
  list.scrollTop=top
  const active=list.querySelector('[aria-pressed="true"]')
  if(active&&(!auto||old!==current))reveal(active)
  if(focused.take||focused.row){
   const prev=list.querySelector(focused.take?'[data-take="'+focused.take+'"]':'[data-row="'+focused.row+'"]')
   ;(prev||active||query).focus({preventScroll:true})
  }
  buttons();drawDetail(false,auto&&old===current)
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
 function change(){sort();draw()}
 desk.focus=v=>{
  if(!matching.has(v)){
   query.value='';scope='required'
   if(groupFilter)groupFilter.value=''
   if(side)side.value=''
   current=v;change()
  }
  select(v,false,true)
 }
 query.oninput=change
 filter.onchange=()=>{scope=filter.value;change()}
 if(side)side.onchange=change
 if(groupFilter)groupFilter.onchange=change
 function operate(cmd){
  const [op,version]=cmd.split('-')
  const take=current?.pair.versions.find(v=>v.side===version)
  switch(op){
   case 'summary':return compare(visible,archive)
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
   case 'reset':query.value='';if(side)side.value='';if(groupFilter)groupFilter.value='';scope='all';change();return
   case 'history':return historyOf(take)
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
  if(d.filter){scope=d.filter;change()}
  else if(d.row){const p=shown.find(p=>p.n===+d.row);if(p)select(preferred(p))}
  else if(d.take){const v=calls.find(v=>v.id===d.take);if(v)select(v)}
  else if(d.version&&current){const v=current.pair.versions.find(v=>v.side===d.version);if(v)select(v,true)}
  else if(d.op)busy(b,()=>operate(d.op))
 },{signal})
 document.addEventListener('keydown',e=>{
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
 draw();schedule()
 return ()=>{revision++;clearTimeout(timer);lifetime.abort();play.stop()}
}
