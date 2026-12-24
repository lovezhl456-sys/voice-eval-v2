import {app,main,$,esc,title,button,chip,link,options,api,apiFile,go,busy,toast} from '../ui.js'
import {waveform} from '../shared/sound.js'
import {connect} from './listen.js'
import {renderForm} from './form.js'
import {inspectSuggestions,wordText} from './suggestions.js'
import {watch,ms,finished,splits,status,moves} from './jobs.js'
import {showCases,canConvert,caseSource} from './cases.js'

let lastId='',position=0,filter='all'
export async function editor(id,anchor,rev){
 const [ver,requested]=String(anchor||'0').split('~')
 const url='labels/'+id
 const [result,jobs,history,cases]=await Promise.all([api(url+'?version='+(Number(ver)||0)),api('labels/prelabel'),api(url+'/prelabel'),api(url+'/cases')])
 const active=()=>rev===app.revision
 if(!active())return
 const d=result.data,items=d.items,old=d.version!==result.versions[0].version
 if(id!==lastId){position=0;filter='all';lastId=id}
 if(requested!==undefined){position=Math.max(0,Number(requested)||0);filter='all'}
 position=Math.min(position,Math.max(0,items.length-1))
 const done=items.filter(finished).length
 const tracks=[{name:'客户',id:d.track},{name:'对侧',id:d.other}]
 main.innerHTML=title(d.title,d.batch+' · '+d.lang+' · '+(splits[d.split]||d.split)+' · '+(d.assignee||'未分配'),
  link('labels','标注库','back')+(old?'':button('assignLabel','分配'))+(cases.length?button('priorCases','关联用例 · '+cases.length,'library'):'')+
  (d.allowed&&d.split==='train'?button('exportLabel','导出训练包','archive'):'') )+
  `<section class="panel labelAudio" id="labelAudio"><div class="spread">
    <div>${chip(d.other?'同步双轨':'单轨')} ${ms(d.durationMs)}　${chip(d.allowed?'训练需审核':'禁止训练导出',d.allowed?'green':'amber')} <span class="small">${esc(d.rights)}</span></div>
    <select aria-label="标注版本" id="revisionPick">${options(Object.fromEntries(result.versions.map(v=>[v.version,'v'+v.version+(v.version===result.versions[0].version?' · 当前':' · 只读')])),String(d.version))}</select></div>
   ${waveform(tracks)}<div class="labelClip"><span id="clipStatus" aria-live="polite"></span>${button('stopLabelClip','停止试听',null,'text')}</div></section>
   <section class="panel labelJobBar" id="predictionBar"></section>
   <div class="labelDesk annotationDesk">
    <section class="panel labelQueue">
     <div class="spread"><h2>片段 · ${items.length}</h2>${old?'':button('newSegment','新增','add','text')}</div>
     <div class="meter"><i style="width:${100*done/(items.length||1)}%"></i></div>
     <div class="spread"><span class="small">已处理 ${done} / ${items.length}</span>
      <select id="segmentFilter" aria-label="筛选片段">${options({all:'全部片段',pending:'未处理',risk:'有疑点',pause:'含停顿',...(caseSource(d)?{ready:'可转用例'}:{}),done:'已处理'},filter)}</select></div>
     <div class="scrollRows" id="segments"></div>
    </section>
    <section class="panel pad" id="labelEmpty" hidden>
     <h2>当前筛选没有片段</h2><p id="retainedSegment" role="status"></p>
     ${button('backToCurrent','清除筛选并返回当前片段','back')}
    </section>
    <section class="panel pad" id="labelEdit"></section></div>`
 const listen=connect(d)
 let editing=null
 const reload=()=>go(url)
 const dirty=()=>!!editing?.dirty()
 const matches=(v)=>filter==='all'||filter==='pending'&&!finished(v)||filter==='done'&&finished(v)||
   filter==='risk'&&v.risks?.length||filter==='pause'&&v.pauses?.length||
   filter==='ready'&&canConvert(d,v)
 function renderQueue(){
  const container=$('#segments'),scroll=container.scrollTop
  const listing=items.map((v,i)=>({v,i})).filter(({v})=>matches(v))
  container.innerHTML=listing.map(({v,i})=>`<button type="button" class="segment ${position===i?'selected':''}" data-act="segment:${i}" aria-pressed="${position===i}">
   <b>${i+1}　${ms(v.startMs)} – ${ms(v.endMs)}</b><span>${esc(v.text||moves[v.action]||'无转写')}</span>
   <small>${esc(status[v.status]||v.status)}${v.risks?.length?' · '+v.risks.length+' 个疑点':''}${v.pauses?.length?' · '+v.pauses.length+' 处停顿':''}</small></button>`).join('')||
   '<p class="small">'+(items.length?'没有符合条件的片段。':'预标完成后将在此列出。也可以手工添加。')+'</p>'
  container.scrollTop=scroll
  for(const el of container.querySelectorAll('[data-act]'))el.onclick=()=>select(+el.dataset.act.split(':')[1],true)
 }
 function mark(focus){
  const box=$('#segments')
  let target
  for(const el of box.querySelectorAll('.segment')){
   const yes=el.dataset.act==='segment:'+position
   el.classList.toggle('selected',yes);el.setAttribute('aria-pressed',String(yes))
   if(yes)target=el
  }
  // 暂时隐藏旧表单，清空筛选后保留选中位置和未保存的输入。
  const returning=!$('#labelEmpty').hidden
  const outside=!!items[position]&&!target
  $('#labelEdit').hidden=outside
  $('#labelEmpty').hidden=!outside
  if(outside){
   listen.stop()
   $('#retainedSegment').textContent='已保留片段 '+(position+1)+' 的位置和表单内容。'
  }
  if(target){
   const a=target.getBoundingClientRect(),b=box.getBoundingClientRect()
   if(a.top<b.top)box.scrollTop+=a.top-b.top
   if(a.bottom>b.bottom)box.scrollTop+=a.bottom-b.bottom
   if(focus)target.focus({preventScroll:true})
   if(returning&&target.getBoundingClientRect().bottom>innerHeight){
    main.querySelector('.labelDesk').scrollIntoView({block:'start',behavior:'instant'})
   }
  }
 }
 function saved(i){
  if(i>position){
   const next=items.findIndex((v,k)=>k>position&&matches(v))
   if(next<0){toast('已保存，已到当前列表末尾');i=position}else i=next
  }
  position=Math.min(i,items.length)
  if(filter!=='all')filter='all'
  reload()
 }
 function select(i,focus=false){
  position=i;mark(focus)
  editing=renderForm(d,{index:i,old,listen,saved,add,inspect,existing:(start,end)=>{
   filter='all';$('#segmentFilter').value=filter;renderQueue()
   select(items.findIndex(p=>p.action==='WAIT'&&p.endMs===start&&p.untilMs===end&&p.status==='timing'))
  }})
 }
 function add(fields){
  if(old)return
  if(position===items.length&&!fields)return
  select(items.length)
  if(fields){
   if(editing.form.querySelector('.draftConflict:disabled')){toast('请先核对未提交的片段草稿');return}
   if(dirty()&&!window.confirm('已有新片段草稿，要替换吗？'))return
   editing.fill(fields)
  }
 }
 function use(p,type,task,suggestion){
  const fields={task,suggestion,status:'pending',action:'',untilMs:''}
  const whole=type==='all'||type==='append'
  if(whole||type==='time')Object.assign(fields,{startMs:p.startMs,endMs:p.endMs})
  if(whole||type==='meaning')Object.assign(fields,{intent:p.intent,tail:p.tail})
  if(whole||type==='text')Object.assign(fields,{text:p.text,words:wordText(p)})
  if(type==='append')add(fields)
  else editing.fill(fields)
 }
 function inspect(key,initial){
  const task=typeof key==='string'?history.find(x=>x.id===key)||{id:key,baseVersion:'—'}:key
  const i=initial??taskPosition(task)
  return inspectSuggestions(d,task,{listen,active,old,dirty,index:position,use,values:editing.values},i)
 }
 function taskPosition(task){return items[position]?.suggestion===task.id?items[position].suggestionIndex:position}
 renderQueue();select(position)
 watch(d,history,jobs.available,rev,{old,dirty,inspect,reload})
 $('#segmentFilter').onchange=e=>{
  filter=e.target.value;renderQueue()
  if(items[position]&&!matches(items[position])){
   const i=items.findIndex(matches)
   if(i>=0){select(i);return}
  }
  mark(false)
 }
 $('#revisionPick').onchange=e=>go(url+'/'+e.target.value)
 const on=(k,cb)=>{const b=main.querySelector('[data-act="'+k+'"]');if(b)b.onclick=()=>busy(b,cb)}
 on('assignLabel',async()=>{
  const assignee=window.prompt('将这份录音分配给谁？',d.assignee)
  if(assignee){await api(url,{version:d.version,assignee});if(active())reload()}
 })
 on('exportLabel',()=>apiFile(url+'/export?version='+d.version,'training-v'+d.version+'.zip'))
 on('backToCurrent',()=>{
  filter='all';$('#segmentFilter').value=filter;renderQueue();mark(true)
 })
 on('newSegment',()=>add())
 on('stopLabelClip',()=>{listen.stop();listen.audio.pause()})
 on('priorCases',()=>showCases(d,cases))
}
