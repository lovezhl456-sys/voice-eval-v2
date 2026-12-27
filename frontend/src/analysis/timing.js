import {app,main,$,esc,title,empty,link,api,go,date,chip,options} from '../ui.js'
import {review,checks,route,decision,names,tone,pairLabels,timingExport} from './timing-data.js'
import {transport,attachTransport,seconds} from './timing-audio.js'
import {showSummary} from './timing-summary.js'
import {readVisit,saveVisit,openVisit,missingSearch,guardList} from '../shared/list-visit.js'
import {evidence} from './gateway.js'

let release=null
export function leaveTiming(){release?.();release=null}
const label=v=>chip(decision(v.verdict),tone(v.verdict))
const destination=source=>'labels/'+source.id+'/'+source.version+'~'+source.position

export async function timing(section,rev){
 const [wanted,candidate='B',initial='',part='']=(section||'').split('?')[0].split('~')
 const {params,search,missing}=readVisit()
 const recent=await api('timing/batches')
 if(app.revision!==rev)return
 const id=wanted||recent[0]?.id
 const back=link('labels','标注库','back','ghost')
 if(!id){main.innerHTML=empty('暂无标注回放','将已核对的标注生成用例，完成回放后可在这里复核时序。',back);return}
 const unavailable=()=>{main.innerHTML=empty('复核范围未恢复','原对照版本不在本批，请重新选择。',link(route(id),'清空筛选并查看默认版本')+back)}
 if(!/^[B-E]$/.test(candidate))return unavailable()
 const slot=candidate
 let job
 try{job=await api('jobs/'+encodeURIComponent(id)+'?candidate='+slot)}
 catch(error){
  if(rev!==app.revision)return
  if(error.status===400&&slot!=='B')return unavailable()
  throw error
 }
 if(app.revision!==rev)return
 if(job.id!==id)throw Error('时序复核批次不匹配。')
 if(job.paired&&job.candidate!==slot||slot!=='B'&&slot.charCodeAt(0)-65>=job.plan.targets.length)return unavailable()
 const library=new Set(app.samples.filter(s=>s.fromLabel&&s.labelScope!=='ASR').map(s=>s.id))
 const indexed=job.rows.map((row,n)=>({...row,n})).filter(r=>library.has(r.sample))
 const batches=new Map(recent.map(j=>[j.id,j.title+' · '+date(j.created)]))
 if(!batches.has(job.id))batches.set(job.id,job.title)
 const pages=Math.ceil(indexed.length/32)
 const contains=(row,run)=>row.a?.id===run||row.b?.id===run
 const found=initial?indexed.findIndex(r=>contains(r,initial)):-1
 const invalidPage=part&&part!=='all'&&(!/^\d+$/.test(part)||Number(part)>=pages)
 const active=part==='all'?'all':part&&!invalidPage?Number(part):Math.max(0,Math.floor(found/32))
 const partial=pages>1&&active!=='all'
 const segment=partial?indexed.slice(active*32,active*32+32):indexed
 const choices=Object.fromEntries(Array.from({length:pages},(_,i)=>[i,(i*32+1)+'–'+Math.min(indexed.length,(i+1)*32)+' / '+indexed.length]))
 choices.all='全批复核 · '+indexed.length+' 题次'
 const report='report/'+job.id+'/all?vs='+slot
 const assigned=new Set(job.plan.samples)
 const endpoint=app.samples.some(s=>assigned.has(s.id)&&['WAIT','PAUSE','REPLY','WAIT_REPLY'].includes(s.labelScope))
  ?link('endpoint/'+job.id+'~'+slot,'判停策略','target'):''
 main.innerHTML=title('时序复核','用留存双轨核对抢答、停声和附和。只读复算，不重拨，不改原报告。',back+endpoint+link('labels/answers/'+job.id+'~'+slot,'回答复核','ear')+link(report,'原报告','jobs'))+
 `<div class="tvSetup panel">
 <label class="tvBatch">批次<select id="tvBatch">${options(Object.fromEntries(batches),job.id)}</select></label>
 ${job.plan.targets.length>2?`<select id="tvSlot" aria-label="对照版本">${options(Object.fromEntries(job.plan.targets.slice(1).map((id,i)=>[String.fromCharCode(66+i),'对照 '+String.fromCharCode(66+i)])),slot)}</select>`:''}
 ${pages>1?`<select id="tvPage" aria-label="复核范围">${options(choices,String(active))}</select>`:''}
 <span class="small">${esc(job.plan.rules||'原规则')} → audio-9.2</span>
 <button id="tvSummary" type="button" disabled>查看汇总与复测</button>
 <button id="tvDownload" type="button" class="ghost" disabled>${pages>1?'导出本页结果':'导出复核结果'}</button>
 </div><div id="tvBody"><p role="status" class="tvBusy">核对双轨与原声选区…</p></div>`
 $('#tvBatch').onchange=e=>go(route(e.target.value))
 const prior=params.get('filter')||'all',kind=params.get('type')||'',delta=params.get('pair')||''
 const paired=job.paired||job.plan.targets.length>1||segment.some(r=>r.b)
 const reason=missing?missingSearch:invalidPage?'原复核页段已不可用。':
  initial&&!segment.some(r=>contains(r,initial))?'原通话已不在指定范围。':
  !Object.hasOwn(checks,prior)||kind&&!Object.hasOwn(names,kind)?'原通话状态或事件类型不再可用。':
  delta&&(!paired||!Object.hasOwn(pairLabels,delta))?'当前版本无法应用原配对条件。':''
 if(reason){
  for(const el of main.querySelectorAll('#tvSlot,#tvPage'))el.disabled=true
  $('#tvBody').innerHTML=empty('复核范围未恢复',reason,link(route(job.id,slot,'',invalidPage?0:active),'清空筛选'))
  return
 }
 if(!indexed.length){
  const hasAsr=app.samples.some(s=>s.labelScope==='ASR'&&job.plan.samples.includes(s.id))
  $('#tvBody').innerHTML=hasAsr?empty('本批没有时序用例','任务报告可按参考原话核对识别终稿。',link(report,'查看识别结果')):
   empty('本批没有标注用例','请选择由标注转成的用例所在批次。',link('labels','回标注库'))
  return
 }
 const rows=await review(job,segment,slot,rev,(now,total)=>{
  if(rev===app.revision&&$('.tvBusy'))$('.tvBusy').textContent='正在复核 '+now+' / '+total+' 通…'
 })
 if(!rows||rev!==app.revision)return
 const list=rows.flatMap(r=>r.versions)
 const stats=Object.entries(checks).map(([k,[name,match]])=>`<button type="button" data-filter="${k}" aria-pressed="${k==='all'}">
  <span>${k==='all'?(partial?'本段全部':'全批全部'):name}</span><span><b>${list.filter(match).length}</b> 通</span></button>`).join('')
 $('#tvBody').innerHTML=`<section class="tvStats" aria-label="筛选前的通话统计">${stats}</section>
 <div class="tvLegend"><span id="tvScope" role="status"></span>
 <button id="tvClear" class="text" type="button" hidden>清空筛选</button>
 <span>上方按通统计，筛选前共 ${list.length} 通　·　结论变化对照原判和复算</span>
 ${paired?`<label>A → ${slot} 复核结果<select id="tvPair" aria-label="按两版时序表现筛选"></select></label>`:''}</div>
 <div class="tvWork">
  <section class="tvQueue panel">
   <div class="tvTools"><input type="search" placeholder="查找题名、编号" aria-label="查找题名或编号" id="tvQuery">
    <select id="tvType" aria-label="事件类型">${options({'':'所有动作',...names},'')}</select></div>
   <div id="tvList" role="group" aria-label="复核清单"></div>
   <div class="tvFoot small"><span id="tvCount"></span><span>↑ ↓ 选题　← → 切版本</span></div>
  </section>
  <section id="tvDetail" class="panel"></section>
 </div>`
 let filter='all',visible=[],chosen=initial,stop=null
 $('#tvSummary').onclick=()=>showSummary(visible,job,partial,paired?slot:'')
 $('#tvDownload').onclick=()=>timingExport(visible,job,{paired,total:indexed.length,loaded:rows.length,selected:visible.length,page:partial?active+1:null})
 const queue=$('#tvList'),body=$('#tvDetail')
 const fields=[$('#tvQuery'),$('#tvType')]
 const pair=$('#tvPair')
 // 只传条件。换段若仍包含原通话则保持选中，否则由目标段定位首个命中项。
 const filters=()=>({filter:filter==='all'?'':filter,type:fields[1].value,pair:pair?.value})
 function persist(){
  saveVisit(route(job.id,slot,chosen,active),filters(),fields[0].value)
 }
 function move(page,nextSlot){
  if(rev!==app.revision)return
  const row=chosen&&indexed.find((r,i)=>(page==='all'||Math.floor(i/32)===Number(page))&&contains(r,chosen))
  const anchor=row?(nextSlot===slot?chosen:row.a?.id):''
  openVisit(route(job.id,nextSlot,anchor,page),filters(),fields[0].value)
 }
 if($('#tvSlot'))$('#tvSlot').onchange=e=>move(active,e.target.value)
 if($('#tvPage'))$('#tvPage').onchange=e=>move(e.target.value,slot)
 function reset(){
  fields.forEach(f=>f.value='')
  if(pair)pair.value=''
  applyFilter('all')
  fields[0].focus()
 }
 $('#tvClear').onclick=reset
 fields[0].value=search
 fields[1].value=kind
 if(pair)pair.innerHTML=options({'':'全部',...pairLabels},delta)
 const hit=t=>checks[filter][1](t)
 const prefer=item=>item.versions.filter(hit).sort((a,b)=>b.rank-a.rank)[0]||item.versions[0]
 function select(row,t,focus=false){
  stop?.();stop=null
  chosen=t.take.id
  persist()
  for(const b of queue.querySelectorAll('button')){
   const current=+b.dataset.n===row.n
   b.setAttribute('aria-pressed',String(current));b.tabIndex=current?0:-1
   if(current){
    if(focus)b.focus({preventScroll:true})
    if(b.offsetTop<queue.scrollTop)queue.scrollTop=b.offsetTop
    if(b.offsetTop+b.offsetHeight>queue.scrollTop+queue.clientHeight)
     queue.scrollTop=b.offsetTop+b.offsetHeight-queue.clientHeight
   }
  }
  body.innerHTML=detail(row,t)
  stop=attachTransport(body,t)
  for(const b of body.querySelectorAll('[data-side]')){
   b.onclick=()=>{select(row,row.versions[+b.dataset.side]);body.querySelector('[aria-pressed="true"]').focus({preventScroll:true})}
  }
 }
 function draw(restore=false){
  const q=fields[0].value.trim().toLowerCase()
  const matching=rows.filter(r=>r.versions.some(hit)&&(!fields[1].value||fields[1].value===r.kind)&&
   (!q||(r.title+' '+(r.n+1)).toLowerCase().includes(q)))
  if(pair){
   const counts={'':'全部 · '+matching.length}
   for(const [key,label]of Object.entries(pairLabels))counts[key]=label+' · '+matching.filter(r=>r.pair===key).length
   pair.innerHTML=options(counts,pair.value)
  }
  visible=matching.filter(r=>!pair?.value||r.pair===pair.value)
  $('#tvCount').textContent=visible.length+' / '+rows.length+' 题'
  const narrowed=q||fields[1].value||pair?.value||filter!=='all'
  const calls=visible.reduce((n,r)=>n+r.versions.length,0)
  $('#tvScope').textContent=(partial?'本页':'全批')+(narrowed?
   '命中 '+visible.length+' / '+rows.length+' 题次 · 同题共 '+calls+' 通':
   ' '+rows.length+' 题次 · '+list.length+' 通，按通筛选，同题并列')
  $('#tvClear').hidden=!visible.length||!narrowed
  $('#tvSummary').disabled=!visible.length
  $('#tvDownload').disabled=!visible.length
  $('#tvDownload').textContent=visible.length<rows.length?'导出筛选结果':partial?'导出本页结果':'导出复核结果'
  const keys=visible.map(r=>JSON.stringify([r.round,...r.versions.map(v=>v.take.id)]))
  guardList($('.tvSetup'),keys,[$('#tvSummary'),$('#tvDownload')],{changed:!restore})
  queue.innerHTML=visible.map(r=>`<button type="button" data-n="${r.n}">
    <span class="tvTopic"><small>${String(r.n+1).padStart(2,'0')}</small><span>${esc(r.title)}</span></span>
    <span class="tvBadges">${r.versions.map(v=>`<span class="tvTag ${tone(v.verdict)}">${v.slot} ${esc(decision(v.verdict))}${v.changed?' · 已变':''}</span>`).join('')}
    ${r.versions.some(v=>v.edge)?chip('临界','amber'):''}</span></button>`).join('')
  if(!visible.length){
   stop?.();stop=null;chosen='';persist()
   body.innerHTML=empty('没有匹配的题目','可切换筛选，或清除搜索条件。','<button id="tvReset" type="button">清除筛选</button>')
   $('#tvReset').onclick=reset
   return
  }
  const same=v=>v.take.id===chosen&&(restore||hit(v))
  const row=visible.find(r=>r.versions.some(same))||visible[0]
  select(row,row.versions.find(same)||prefer(row))
 }
 function applyFilter(k,restore=false){
  filter=k
  for(const b of $('#tvBody').querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',String(k===b.dataset.filter))
  draw(restore)
 }
 for(const b of $('#tvBody').querySelectorAll('[data-filter]'))b.onclick=()=>applyFilter(b.dataset.filter)
 fields[0].oninput=fields[1].onchange=()=>draw()
 if(pair)pair.onchange=()=>draw()
 queue.onclick=e=>{
  const row=visible.find(r=>r.n===Number(e.target.closest('button')?.dataset.n))
  if(row)select(row,prefer(row),true)
 }
 queue.onkeydown=e=>{
  if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)||!visible.length)return
  e.preventDefault()
  const i=visible.findIndex(r=>r.versions.some(t=>t.take.id===chosen))
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   const row=visible[i];select(row,e.key==='ArrowLeft'?row.versions[0]:row.versions.at(-1),true);return
  }
  const next=e.key==='Home'?0:e.key==='End'?visible.length-1:i+(e.key==='ArrowDown'?1:-1)
  const row=visible[Math.max(0,Math.min(visible.length-1,next))]
  select(row,prefer(row),true)
 }
 release=()=>stop?.()
 applyFilter(prior,true)
}

function detail(row,t){
 const {take,check:c,detail:d}=t
 const versions=row.versions.map((v,i)=>`<button class="tvCompare" type="button" data-side="${i}" aria-pressed="${v===t}">
  <span>${v.slot}　${esc(v.name?.split(' · ').slice(0,2).join(' · ')||'当前版本')}</span>
  <span>${v.changed?`<span class="small">原判 ${esc(decision(v.previous))} →</span> `:''}${label(v)}</span></button>`).join('')
 const changed=c.timing?.changes||[]
 const note=changed.length?`<div class="tvEdge">${chip('临界','amber')} 起点调整 ${changed.map(x=>(x.offsetMs>0?'+':'')+x.offsetMs+' ms 为'+esc(decision(x.verdict))).join('、')}。以核准起点为准。</div>`:''
 const reason=d?.detail||c.notice
 const source=c.source
 return `<div class="tvHead"><span>${esc(names[row.kind]||'回放')} · 第 ${row.round} 遍</span>
  ${source?link(destination(source),'原标注 v'+source.version,'ear','text'):''}${link('calls/'+take.id,'完整通话','arrow','text')}</div>
 <h2>${esc(row.title)}</h2><div class="tvVersions">${versions}</div>
 <div class="tvReason ${tone(t.verdict)}" aria-live="polite"><b>${t.slot} · ${esc(decision(t.verdict))}</b>
  ${esc(reason)}${c.action==='REPLY'&&take.result?.firstMs!=null?' · 句末至首声 '+take.result.firstMs+' ms':''}</div>
 ${note}
 ${transport(t)}
 ${evidence(take.result)}
 <div class="tvCaption">${source?'原声基准 '+seconds(source.fromMs)+' · ':''}${c.action==='WAIT'?'黄色为停顿，绿色为核对的续说范围。':'黄色为已核准的事件。'}红线为复听定位点。</div>`
}
