import {app,main,modal,esc,icon,requestId,dialog,toast,selectPlan,access} from '../ui.js'
import {read,store,remove,canRestore,warnStorage,copyPlan,forgetPlan} from './storage.js'
import {capture,restore,suspendAudio} from './view.js'
import {isProbe,pageKey,titleFor,viewState} from './routes.js'

const bar=document.querySelector('#workTabs'),list=bar.querySelector('[role=tablist]')
const storageKey='voice-workspace:2:'+location.pathname
let tabs=[],savedTabs=[],mru=[],active=null,pending=null,suspended=null,keyboard=false,role,initialized=false,rememberTimer,restoring=false
const pathNow=()=>location.hash.slice(1)||'home'
const allowed=(path,admin)=>admin||!isProbe(path)&&!/^insight(?:\/|$)/.test(path)
const find=id=>tabs.find(t=>t.id===id)
const item=id=>list.querySelector('[data-open="'+id+'"]')
export const current=()=>active
export function isCurrent(tab,rev){return active===tab&&app.revision===rev}
export function onSuspend(fn){suspended=fn}
function create(path,data={},origin=active?.id,plan=active?.plan||'primary'){
 return {id:requestId(),path,key:pageKey(path),title:titleFor(path),data,origin,plan,view:{},history:{},dirty:false}
}
function load(admin){
 try{
  const saved=JSON.parse(read(storageKey))
  if(!saved)return
  if(saved.role!==admin||!Array.isArray(saved.tabs)){remove(storageKey);return}
  const valid=t=>t&&typeof t.path==='string'&&t.path.length<2048&&/^[a-f0-9]{32}$/.test(t.id)&&
   t.data&&t.view&&t.history&&typeof t.title==='string'&&allowed(t.path,admin)
  tabs=saved.tabs.filter(valid)
  savedTabs=(Array.isArray(saved.savedTabs)?saved.savedTabs:[]).filter(t=>valid(t)&&!find(t.id))
  mru=(saved.mru||[]).filter(find)
  if(find(saved.active)?.path===pathNow())active=find(saved.active)
 }catch{warnStorage()}
}
export function persist(){
 if(!initialized)return false
 try{return store(storageKey,JSON.stringify({role,tabs,savedTabs,mru,active:active?.id},(key,value)=>
  ['confirmed','authorized','rights','consent','ref','requestKey','digest','listened','csrf','token','password','grant','uriInput'].includes(key)?undefined:value))}
 catch{warnStorage();return false}
}
function updatePosition(){
 if(!active||main.inert||restoring)return
 if(pageKey(pathNow())===active.key&&(!history.state?.workTab||history.state.workTab===active.id)){
  active.path=pathNow();active.history=viewState(history.state)
 }
 capture(main,active.view)
}
function soon(){
 if(restoring||!active)return
 clearTimeout(rememberTimer)
 rememberTimer=setTimeout(()=>{updatePosition();persist()},120)
}
export function mark(dirty=true,tab=active){
 if(!tab)return
 tab.dirty=dirty
 const el=item(tab.id)
 if(el){el.closest('.workTab').classList.toggle('isDirty',dirty);el.setAttribute('aria-label',tab.title+(dirty?'，未保存':''))}
 soon()
}
export function rename(title,tab=active){
 if(!tab||tab.title===title)return
 tab.title=title
 const el=item(tab.id)
 if(el){el.querySelector('span').textContent=title;el.title=title;el.setAttribute('aria-label',title+(tab.dirty?'，未保存':''))}
 persist()
}
export function retarget(path,tab=active){
 if(!tab)return
 tab.key=pageKey(path);tab.path=path
 if(tab===active)history.replaceState({...history.state,workTab:tab.id},'','#'+path)
 persist()
}
function paint(){
 list.innerHTML=tabs.map(t=>{
  const selected=t===active
  return '<div class="workTab'+(t.dirty?' isDirty':'')+'"><button type="button" role="tab" data-open="'+t.id+
   '" id="wt-'+t.id+'" aria-selected="'+selected+'" aria-controls="workspace" tabindex="'+(selected?0:-1)+'" title="'+esc(t.title)+
   '" aria-label="'+esc(t.title+(t.dirty?'，未保存':''))+'"><span>'+esc(t.title)+'</span></button>'+
   (t.key==='home'?'':'<button type="button" tabindex="-1" data-x="'+t.id+'" aria-label="关闭 '+esc(t.title)+'">'+icon('close',14)+'</button>')+'</div>'
 }).join('')
 if(active){
  main.setAttribute('aria-labelledby','wt-'+active.id)
  const el=item(active.id)
  if(el){
   const box=el.parentElement
   if(box.offsetLeft<list.scrollLeft)list.scrollLeft=box.offsetLeft
   else if(box.offsetLeft+box.offsetWidth>list.scrollLeft+list.clientWidth)list.scrollLeft=box.offsetLeft+box.offsetWidth-list.clientWidth
  }
 }
 bar.querySelector('[data-copy]').hidden=!active||!copyable(active.path)
 bar.querySelector('[data-add]').hidden=!app.admin
 document.querySelector('#probeStart').hidden=!app.admin
 bar.hidden=false
}
function stash(){
 clearTimeout(rememberTimer)
 updatePosition()
 if(!active)return
 if(!main.inert)capture(main,active.view)
 suspended?.();suspended=null;suspendAudio()
 persist()
}
// 旧入口的离开确认必须先完成，取消后保留原 DOM、声音和焦点。
export function denied(){
 if(active)history.replaceState({...active.history,workTab:active.id},'','#'+active.path)
 if(active)restore(main,{focus:active.view.focus,y:active.view.y},keyboard)
 pending=null;keyboard=false
}
export function leaving(){
 stash();restoring=true
}
export function enter(path,admin){
 if(!initialized){role=admin;load(admin);initialized=true}
 if(role!==admin){
  role=admin;tabs=[];savedTabs=[];active=null;mru=[];pending=null;remove(storageKey)
 }
 const key=pageKey(path),from=active
 const byHistory=find(history.state?.workTab)
 let tab=pending?.tab
 const explicit=!!tab
 if(!tab&&byHistory?.key===key)tab=byHistory
 if(!tab&&active?.key===key)tab=active
 if(!tab)tab=tabs.find(t=>t.key===key&&(!history.state?.voiceOrigin?.workTab||t.origin===history.state.voiceOrigin.workTab))
 if(!allowed(path,admin)){
  tab=tabs.find(t=>t.key==='home')||create('home')
  path='home';history.replaceState(null,'','#home')
 }
 if(!tab)tab=create(path)
 if(!tabs.some(t=>t.key==='home')&&path!=='home')tabs.unshift(create('home',{},null,'primary'))
 if(!tabs.includes(tab))tabs.push(tab)
 savedTabs=savedTabs.filter(s=>s!==tab)
 // 外部深链接带新的绝对听点时，旧听点不得覆盖用户明确选择。
 if(!explicit&&tab.path!==path&&/^(calls|trace)\//.test(path)){tab.view={};delete tab.data.trace}
 if(pending?.closing)drop(pending.closing,pending.keep)
 active=tab
 keyboard=pending?.keyboard||false
 pending=null
 tab.path=path;tab.key=pageKey(path)
 if(!explicit&&from!==tab&&history.state?.voiceOrigin)tab.origin=from?.id
 if(!explicit&&from!==tab&&from&&['new','library'].includes(path.split('/')[0])&&from.plan!==tab.plan&&!byHistory){
  const related=tabs.find(t=>t.key===key&&t.plan===from.plan)
  if(related){active=tab=related}
  else if(tabs.some(t=>t.path==='new'&&t.plan===tab.plan)){
   active=tab=create(path,{},from.id,from.plan);tabs.push(tab)
  }
 }
 if(path==='new'||path.startsWith('library')){
  if(!explicit&&from&&from.plan!==tab.plan&&!byHistory)tab.plan=from.plan
  selectPlan(tab.plan)
 }else if(from)tab.plan=from.plan
 const previous=history.state||{}
 history.replaceState({...previous,workTab:tab.id},'')
 app.workTab=tab
 mru=[tab.id,...mru.filter(id=>id!==tab.id&&find(id))]
 paint();persist()
 return tab
}
export function mounted(located=false){
 if(!active)return
 active.path=pathNow();active.key=pageKey(active.path)
 active.history=viewState(history.state)
 if(!history.state?.workTab)history.replaceState({...history.state,workTab:active.id},'')
 if(!located||keyboard)restore(main,active.view,keyboard)
 if(keyboard)item(active.id)?.focus({preventScroll:true})
 keyboard=false;restoring=false;persist()
}
function show(tab,options={}){
 if(!tab)return
 if(active===tab&&!options.reload){if(options.keyboard)item(tab.id)?.focus({preventScroll:true});return}
 updatePosition()
 pending={tab,...options}
 history.pushState({...tab.history,workTab:tab.id,workResumed:true},'','#'+tab.path)
 window.dispatchEvent(new Event('hashchange'))
}
export function openTab(path,{fresh=false,data={},dirty=false,title='',origin=active?.id}={}){
 const existing=!fresh&&tabs.find(t=>t.key===pageKey(path)&&
  (!path.startsWith('probeCall/')||t.origin===origin))
 const tab=existing||create(path,data,origin)
 if(!existing){tab.dirty=dirty;if(title)tab.title=title}
 show(tab)
 return tab
}
export function backToSource(fallback='probes'){
 const tab=find(active?.origin)
 if(tab)show(tab)
 else openTab(fallback)
}
export function source(){return find(active?.origin)}
function copyable(path){
 return isProbe(path)&&!/^probeTask/.test(path)||/^(new|calls|report|trace|issues|compare|jobs)(\/|\?|$)/.test(path)
}
function duplicate(){
 if(!copyable(active.path))return
 updatePosition()
 const tab=structuredClone(active)
 tab.id=requestId();tab.data.copyKey=tab.id;tab.title+=' · 副本'
 if(tab.data.localDrafts){
  tab.data.localDrafts=tab.data.localDrafts.map(key=>{
   const dest=key.replace(':'+active.id+'[',':'+tab.id+'['),raw=read(key)
   if(dest!==key&&raw)store(dest,raw)
   return dest
  })
 }
 if(active.path==='new'){tab.plan=tab.id;copyPlan(active.plan,tab.plan);tab.dirty=true}
 if(tab.data.draftId){delete tab.data.draftId;delete tab.data.draftRevision;tab.path='probeFlow';tab.key='probeFlow'}
 show(tab)
}
function drop(tab,keep){
 tabs=tabs.filter(t=>t!==tab);mru=mru.filter(id=>id!==tab.id)
 if(keep){savedTabs.push(tab);return}
 for(const key of tab.data.localDrafts||[])if(key.startsWith('voice-edit:'+location.pathname+':'+tab.id+'['))remove(key)
 if(tab.path==='new'&&tab.plan!=='primary'&&!tabs.some(t=>t.path==='new'&&t.plan===tab.plan)){
  forgetPlan(tab.plan)
  for(const t of tabs)if(t.plan===tab.plan)t.plan='primary'
  if(active?.plan==='primary')selectPlan('primary')
 }
}
function closeTab(tab,discard=false,keep=false){
 if(!tab||tab.key==='home')return
 if(tab.dirty&&!discard){
  const park='<button data-park>暂存到本窗口并关闭</button>'
  dialog('保留未保存的修改？','<p>'+esc(tab.title)+' 仍有未保存的内容。可返回编辑，或丢弃本页签的修改。</p>'+
   '<div class="buttons end"><button data-stay>返回编辑</button><button data-drop class="danger">丢弃并关闭</button>'+
   park+(tab.path.startsWith('probeFlow/')||['probeFlow','probeFlows'].includes(tab.path)?'<button data-save class="primary">保存草稿并关闭</button>':'')+'</div>')
  modal.querySelector('[data-park]').onclick=()=>{
   if(!persist()||!canRestore()){modal.querySelector('#error').hidden=false;modal.querySelector('#error').textContent='存储不可用，请返回编辑，内容仍保留在当前页。';return}
   modal.close();closeTab(tab,true,true);toast('已暂存，可从页签列表恢复')
  }
  modal.querySelector('[data-stay]').onclick=()=>{modal.close();show(tab)}
  modal.querySelector('[data-drop]').onclick=()=>{modal.close();closeTab(tab,true)}
  const save=modal.querySelector('[data-save]')
  if(save)save.onclick=async()=>{
   save.disabled=true
   try{
    const {api}=await import('../ui.js')
    const f=tab.data
    await api('probes/flows/drafts',{id:f.draftId,revision:f.draftRevision||0,draft:f.form})
    modal.close();closeTab(tab,true)
   }catch(e){toast(e.message);save.disabled=false}
  }
  return
 }
 if(tab!==active){
  const focused=list.contains(document.activeElement)
  drop(tab,keep);paint();persist()
  if(focused)item(active.id)?.focus({preventScroll:true})
  return
 }
 const next=mru.map(find).find(t=>t&&t!==tab)||tabs.find(t=>t!==tab)
 if(next)show(next,{keyboard:true,closing:tab,keep})
}
function picker(){
 dialog('已打开的页签','<label>查找页面或编号<input type="search" autofocus></label><div class="workList"></div>')
 const q=modal.querySelector('input'),host=modal.querySelector('.workList')
 const refresh=()=>{host.innerHTML=[...tabs,...savedTabs].filter(t=>(t.title+' '+t.path).toLowerCase().includes(q.value.toLowerCase())).map(t=>
  '<button data-jump="'+t.id+'">'+esc(t.title)+(savedTabs.includes(t)?' · 暂存，点击恢复':t.dirty?' · 未保存':'')+'</button>').join('')||'<p>没有匹配的页签</p>'}
 q.oninput=refresh;refresh()
 host.onclick=e=>{const b=e.target.closest('[data-jump]');if(b){modal.close();show(find(b.dataset.jump)||savedTabs.find(t=>t.id===b.dataset.jump))}}
}
bar.onclick=e=>{
 const b=e.target.closest('button')
 if(!b)return
 if(b.dataset.x)closeTab(find(b.dataset.x))
 if(b.dataset.open)show(find(b.dataset.open),{keyboard:e.detail===0})
 if(b.hasAttribute('data-copy'))duplicate()
 if(b.hasAttribute('data-picker'))picker()
 if(b.hasAttribute('data-add'))openTab('probes',{fresh:true})
}
list.onkeydown=e=>{
 const tab=find(e.target.dataset.open)
 if(!tab||e.altKey||e.metaKey||e.ctrlKey)return
 const index=tabs.indexOf(tab),len=tabs.length
 const to={Home:0,End:len-1,ArrowRight:(index+1)%len,ArrowLeft:(index+len-1)%len}
 if(e.key==='Delete'){e.preventDefault();if(tab===active)closeTab(tab)}
 if(e.key in to){e.preventDefault();show(tabs[to[e.key]],{keyboard:true})}
}
document.querySelector('#probeStart').onclick=()=>openTab('probeDial')
document.addEventListener('pointerdown',()=>{if(active&&!restoring)updatePosition()},true)
document.addEventListener('focusin',soon)
document.addEventListener('input',soon)
document.addEventListener('scroll',soon,true)
document.addEventListener('click',event=>{
 const a=event.target.closest('a[href^="#"]')
 if(!a||event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.button!==0)return
 updatePosition()
 if(a.closest('#nav')&&!modal.open){
  const path=a.hash.slice(1)
  const prior=tabs.find(t=>t.key===pageKey(path))
  if(prior&&prior!==active){event.preventDefault();show(prior)}
 }
})
window.addEventListener('pagehide',stash)
window.addEventListener('beforeunload',e=>{
 updatePosition()
 if((!persist()||!canRestore())&&[...tabs,...savedTabs].some(t=>t.dirty||t.path==='new')){e.preventDefault();e.returnValue=''}
})
window.addEventListener('popstate',()=>{
 const target=find(history.state?.workTab)
 if(target&&target!==active&&target.path===active?.path&&target.path===pathNow())
  window.dispatchEvent(new Event('hashchange'))
})
export function canSignOut(){
 return ![...tabs,...savedTabs].some(t=>t.dirty)||window.confirm('退出管理会清除本窗口的工作页签和未提交的修改。确认退出吗？')
}
export function revoke(){
 access('')
 suspended?.();suspended=null;suspendAudio()
 for(const tab of [...tabs,...savedTabs]){
  for(const key of tab.data.localDrafts||[])if(key.startsWith('voice-edit:'+location.pathname+':'+tab.id+'['))remove(key)
  forgetPlan(tab.plan)
 }
 tabs=[];savedTabs=[];active=null;mru=[];pending=null;role=false;remove(storageKey)
 app.admin=false;app.workTab=null
 main.replaceChildren();list.replaceChildren()
 history.replaceState(null,'','#home')
}
export function jumpToOrigin(id,from){
 const tab=find(id)
 if(!tab||'#'+tab.path!==from)return false
 show(tab);return true
}

// 标题区在窄窗口可能换行，列表可用高度以实际的两行导航为准。
const header=document.querySelector('header')
const measure=new ResizeObserver(()=>{
 document.documentElement.style.setProperty('--work-head',header.offsetHeight+'px')
 document.documentElement.style.setProperty('--work-strip',bar.offsetHeight+'px')
})
measure.observe(header);measure.observe(bar)
