import {app,main,$,title,button,link,empty,esc,api,go,busy,dialog} from '../ui.js'
import {openSemantic} from './semantic/selection.js'
import {releaseListen} from './listen.js'
import {reviewForm} from './turn-form.js'
import {batchCases} from './batch-cases.js'
import {checkForm,loadText} from './transcript/review.js'

// 当前标签页只记位置、版本和处理状态。重开时从服务端重读名称和版本，不在本地缓存音轨、正文或审核结论。
const key='vl-turn-guide-v1'
const states={todo:'待看',saved:'已确认',skip:'已跳过'}
let pending=null
// 只在页面中保留编辑状态。队列切换、返回及关闭标签页都保护尚未提交的输入。
export function canLeaveGuide(){
 return !pending?.()||window.confirm('这段还有未保存的修改。放弃修改并离开吗？')
}
function watchEdits({changed,signal}){
 pending=changed
 signal.addEventListener('abort',()=>{if(pending===changed)pending=null},{once:true})
 window.addEventListener('beforeunload',e=>{
  if(!changed())return
  e.preventDefault();e.returnValue=true
 },{signal})
}
function read(){
 try{
  const q=JSON.parse(sessionStorage.getItem(key))
  if(!Array.isArray(q?.items)||!q.items.length||q.items.length>200||!Number.isInteger(q.at)||q.at<0||q.at>q.items.length)return
  if(q.items.every(r=>/^[a-zA-Z0-9-]{1,80}$/.test(r.id)&&Number.isInteger(r.version)&&r.version>0&&Object.hasOwn(states,r.mark)
    &&(!r.positions||Array.isArray(r.positions)&&r.positions.every(i=>Number.isInteger(i)&&i>=0))))return q
 }catch{}
}
function store(q){
 const {at,items,mode,focus}=q
 sessionStorage.setItem(key,JSON.stringify({at,mode,focus,items:items.map(({id,version,mark,positions})=>({id,version,mark,positions}))}))
}
export function guideLink(){
 const q=read()
 if(!q)return ''
 const done=q.items.filter(x=>x.mark==='saved').length
 return `<div class="resumeGuide">${q.mode==='text'?'转写校对':'连续复核'} · 本标签页已完成 ${done} / ${q.items.length} 份 ${link('labels/guide','返回复核队列','arrow','text')}</div>`
}
export function beginGuide(records,mode='timing',focus='INTERACTION'){
 if(!records.length||records.length>200)throw new Error('连续复核每次选 1 至 200 份录音，请按批次选择')
 const old=read()
 if(old&&old.items.some(x=>x.mark==='todo')&&!window.confirm('替换此标签页尚未看完的队列？已保存的标注会保留。'))return
 store({at:0,mode,focus,items:records.map(r=>({id:r.id,version:r.version,mark:'todo'}))})
 go('labels/guide')
}
export async function guide(rev){
 const queue=read(),valid=()=>rev===app.revision
 if(!queue){main.innerHTML=empty('没有正在复核的录音','在标注库勾选预标完成的录音，点击「连续复核」。',link('labels','回标注库','back'));return}
 const labels=await api('labels')
 if(!valid())return
 const map=new Map(labels.map(r=>[r.id,r])),list=queue.items,proof=queue.mode==='text'
 const focus=queue.focus==='FIRST'?'FIRST':'INTERACTION'
 for(const r of list){
  const source=map.get(r.id)
  r.title=source?.title||'无法读取录音'
  r.batch=source?.batch||'标注复测'
  r.training=source?.splitName==='train'
  r.stale=source?.version!==r.version
 }
 main.innerHTML=title(proof?'连续校对转写':'连续复核',proof?'逐段复听有分歧的录音。只确认文字，保留已核准的时序。':(focus==='FIRST'?'首问优先':'互动优先')+' · 每份核准一处时序。确认前请听前后文。',
  link('labels','标注库','back')+button('guideKeys','快捷键',null,'text')+button('guideConvert',proof?'本轮转写生成识别用例':'已确认项转用例','library','primary'))+
  `<div class="guideDesk"><section class="panel guideRail" aria-label="队列进度">
    <div class="guideCount"></div><div class="guideRows" aria-label="复核队列"></div>
    <div class="guideBottom">${button('guideSummary','查看小结',null,'text')+button('guideClose','移除队列',null,'text')}</div></section>
    <section class="panel guideFocus" aria-live="off"></section></div>`
 const host=$('.guideFocus'),rail=$('.guideRows'),desk=$('.guideDesk')
 const ctl=name=>main.querySelector('[data-act="'+name+'"]')
 const saved=()=>list.filter(r=>!r.stale&&!r.training&&(proof?r.positions?.length:r.mark==='saved'))
 const segmentCount=arr=>arr.reduce((n,r)=>n+(r.positions?.length||0),0)
 const marked=k=>list.filter(r=>r.mark===k).length
 let generation=0,saving=false
 function draw(){
  const done=marked('saved'),skipped=marked('skip')
  $('.guideCount').innerHTML=`<b>${done} / ${list.length} 已完成</b><span class="small">跳过 ${skipped}</span>
   <div class="meter"><i style="width:${100*done/list.length}%"></i></div>`
  ctl('guideConvert').disabled=!saved().length||saving
  const scroll=rail.scrollTop
  rail.innerHTML=list.map((r,i)=>`<button type="button" data-at="${i}" aria-current="${i===queue.at?'step':'false'}" class="${i===queue.at?'selected':''}">
   <span>${i+1}</span><span title="${esc(r.title)}">${esc(r.title)}</span>
   <small data-state="${r.stale?'changed':r.mark}">${r.stale?'已变更':states[r.mark]}</small></button>`).join('')
  rail.scrollTop=scroll
  const current=rail.querySelector('[aria-current="step"]')
  if(current){
   const r=current.getBoundingClientRect(),box=rail.getBoundingClientRect()
   if(r.top<box.top)rail.scrollTop-=box.top-r.top
   if(r.bottom>box.bottom)rail.scrollTop+=r.bottom-box.bottom
  }
 }
 function goNext(){
  const remaining=list.findIndex((r,i)=>i>queue.at&&r.mark==='todo')
  const open=remaining>=0?remaining:list.findIndex(r=>r.mark==='todo')
  return show(open>=0?open:list.length)
 }
 function stats(){
  const pending=list.findIndex(r=>r.mark==='todo'),skip=list.findIndex(r=>r.mark==='skip')
  const stale=list.filter(r=>r.stale).length
  host.innerHTML=empty(proof?'本轮已确认 '+segmentCount(list)+' 段原话':'本轮已确认 '+saved().length+' 份时序',
   '还有 '+marked('todo')+' 份待处理，已跳过 '+marked('skip')+' 份。'+(stale?stale+' 份版本有变更，请重新选择。':'')+
    (proof?'可预览本轮 '+segmentCount(saved())+' 段，训练组不转用例。':'转用例前可以逐条核对回放范围。'),
   (pending>=0?button('reviewRest','继续复核','arrow'):'')+(skip>=0?button('reviewSkip','回看跳过项','ear'):'')+
    (!proof&&saved().length?button('guideSemantic','语义标注与转题','annotate'):'')+
    (saved().length?button('reviewCases','预览用例','library','primary'):link('labels','返回标注库','back')))
  if(pending>=0)ctl('reviewRest').onclick=()=>show(pending)
  if(skip>=0)ctl('reviewSkip').onclick=()=>show(skip)
  if(!proof&&saved().length)ctl('guideSemantic').onclick=()=>busy(ctl('guideSemantic'),()=>openSemantic(saved()))
  if(saved().length)ctl('reviewCases').onclick=()=>ctl('guideConvert').click()
 }
 async function show(i){
  if(!valid()||saving)return
  const id=++generation,active=()=>valid()&&generation===id
  queue.at=i;store(queue);releaseListen();draw()
  if(i>=list.length){stats();return}
  const r=list[i],url='labels/'+r.id+(proof?'':'/moments')
  function skip(){
   if(!active()||saving||!canLeaveGuide())return
   if(r.mark!=='saved')r.mark='skip'
   return goNext()
  }
  function unavailable(msg,retry=false){
   host.innerHTML=empty(r.title,msg,link('labels/'+r.id,'回查标注','ear')+(retry?button('reviewRetry','重新读取','repeat'):'')+button('guideNext',r.mark==='saved'?'下一份':'跳过这份','arrow','primary'))
   ctl('guideNext').onclick=skip
   if(retry)ctl('reviewRetry').onclick=()=>show(i)
  }
  if(r.stale||r.mark==='saved'){
   unavailable(r.stale?'标注版本有变动，已从本轮转题排除。请核对后重新选择。':'已保存至 v'+r.version+'。需要更改请进入逐段标注。')
   return
  }
  host.innerHTML='<p class="pad" role="status">正在定位原声…</p>'
  try{
   const d=proof?loadText((await api(url)).data,r.version):await api(url+'?version='+r.version+'&focus='+focus)
   if(!active())return
   if(d.notice){unavailable(d.notice);return}
   const render=proof?checkForm:reviewForm
   const edit=render(host,d,{skip,active,save:async(body,more=false)=>{
    if(!active()||saving)return
    saving=true;desk.inert=true;ctl('guideConvert').disabled=true
    try{
     const result=await api(url,proof?body:{...body,focus})
     if(!active())return
     if(result.version!==r.version+1)throw new Error('请回到标注库核对保存版本')
     if(proof)r.positions=[...new Set([...(r.positions||[]),body.index])]
     r.mark=more?'todo':'saved';r.version=result.version;store(queue)
    }finally{
     saving=false;desk.inert=false
     if(active())ctl('guideConvert').disabled=!saved().length
    }
    if(active())await (more?show(i):goNext())
   }})
   watchEdits(edit)
  }catch(e){if(active())unavailable(e.message,true)}
 }
 rail.onclick=e=>{const b=e.target.closest('button[data-at]');if(b&&+b.dataset.at!==queue.at&&canLeaveGuide())show(+b.dataset.at)}
 ctl('guideSummary').onclick=()=>{if(canLeaveGuide())show(list.length)}
 ctl('guideClose').onclick=()=>{
  if(!window.confirm((pending?.()?'这段未保存的修改会丢失。':'')+'移除此标签页的复核队列？已保存的版本会保留。'))return
  releaseListen()
  sessionStorage.removeItem(key);go('labels')
 }
 ctl('guideConvert').onclick=()=>busy(ctl('guideConvert'),()=>batchCases(saved(),()=>{},proof?'proof':'normal'))
 ctl('guideKeys').onclick=()=>dialog('连续复核快捷键',`<div class="labelKeys"><p>Alt / ⌥ ＋ P　${proof?'听原片段':'听前后文'}，Esc 停止试听</p>
  <p>Alt / ⌥ ＋ ${proof?'1、2　使用主转写或对照文字':'1、2、3、4　依次选接话、等待、打断或附和'}</p>
  <p>Ctrl / ⌘ ＋ 回车　确认并保存本条${proof?'转写':'时序'}</p><p>Alt / ⌥ ＋ ↓　跳过本条，稍后可回看</p>
  <p>切换录音会保留队列位置。离开前请先确认想保留的修改。</p></div>`)
 await show(queue.at)
}
