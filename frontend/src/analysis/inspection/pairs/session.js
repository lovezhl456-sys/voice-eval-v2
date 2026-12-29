import {dialog,modal,esc} from '../../../ui.js'
import {supports,rowId,initialScope} from './eligibility.js'
import {readLinks,rebuild} from './facts.js'
import {button,list,download} from './queue.js'
import {checkpoint,previous,position,focusOrigin,select,progress,rememberList,restoreList} from './navigation.js'
import {detail} from './detail.js'
import {connectPlayer,recordingKey} from './player.js'
import {discard,track} from './edits.js'
import {versions,semantic,rereadSemantic} from './version.js'
import {refreshCurrent,submit} from './save.js'

// 保存后原投递、证据与轮次没变时保留播放节点，不重载音轨或丢失播放位置。
function redraw(s,keep){
 const html=s.inList?list(s):detail(s)
 if(!keep){s.box.innerHTML=html;return}
 const fragment=document.createElement('template')
 fragment.innerHTML=html
 for(const selector of ['.pr-nav','.pr-current','.pr-rule','.pr-switch','.pr-opinion']){
  s.box.querySelector(selector).replaceWith(fragment.content.querySelector(selector))
 }
 const audio=s.box.querySelector('.pr-audio')
 while(audio.nextSibling)audio.nextSibling.remove()
 const from=fragment.content.querySelector('.pr-audio')
 while(from.nextSibling)audio.parentElement.append(from.nextSibling)
}
function view(s,focus){
 const c=s.inList?null:s.rows.get(s.n).sides.find(x=>x.c.k===s.side).c
 const t=c?.turns.find(t=>t.turn===s.turn)
 const keep=c&&s.player?.key===recordingKey(c,t)
 s.reset(keep)
 redraw(s,keep)
 if(s.message){s.notice.textContent=s.message;s.notice.hidden=false;s.message=''}
 if(!s.inList){
  if(keep)s.player.bind()
  else s.player=connectPlayer(s.box,c,t,s.positions)
  for(const form of s.box.querySelectorAll('#ixRuleForm,#pairOpinion')){
   track(s,form,form.id==='ixRuleForm')
   form.onsubmit=e=>{
    e.preventDefault()
    if(form.inert||s.unverified)return
    s.run(e.submitter,live=>submit(s,form,e.submitter?.value,live),true)
   }
  }
  if(s.unverified)s.showError('保存状态需要核对，请先读取最新依据。')
 }
 if(s.ctx.range?.delta)for(const el of s.box.querySelectorAll('form,[data-pair=export],[data-pair=semantic]')){
  if(el.tagName==='FORM')el.inert=true
  else el.disabled=true
 }
 checkpoint(s)
 const el=s.box.querySelector(focus||(s.inList?'#prCount':'#prTitle'))
 el?.focus({preventScroll:true})
 if(s.inList)restoreList(s)
}
function wires(s){
 const {box,ctx}=s
 const events=new AbortController()
 const exit=(navigate=false)=>{
  if(!discard(s))return false
  checkpoint(s,navigate)
  events.abort()
  s.reset();ctx.pairs=null
  modal.close()
  if(!navigate){
   if(s.redraw)ctx.redraw()
   requestAnimationFrame(()=>focusOrigin(s))
  }
  return true
 }
 ctx.pairs={leave(){
  if(exit(true))return true
  history.replaceState({...s.originState,pairReview:s.savedPoint},'',s.path)
  return false
 }}
 const options={signal:events.signal}
 window.addEventListener('beforeunload',e=>{
  if(s.edits.size||s.semanticDirty||s.saving){e.preventDefault();e.returnValue=''}
 },options)
 modal.addEventListener('cancel',e=>{e.preventDefault();exit()},options)
 modal.addEventListener('click',e=>{
  if(e.target.closest('[data-act=close]')){e.preventDefault();e.stopImmediatePropagation();exit()}
 },{...options,capture:true})
 const action=(op,el)=>{
  const [cmd,value]=op.split(':')
  if(cmd==='back')return exit()
  if(cmd==='retry')return s.load(s.request)
  if(cmd==='play')return s.player?.play(value)
  if(cmd==='export'&&!ctx.range?.delta)return download(s.stats)
  if(cmd==='history')return s.run(el,live=>versions(s,box.querySelector('[data-versions]'),live))
  if(cmd==='check'){
   if(s.semanticDirty&&!s.semanticSaved)return s.run(el,live=>rereadSemantic(s,live))
   s.semanticDirty=false
   return s.run(el,live=>refreshCurrent(s,live))
  }
  if(cmd==='return'){
   if(s.semanticDirty&&!confirm('未核准的语义编辑将丢失。返回本题？'))return
   s.semanticDirty=false
   if(s.semanticSaved)return s.run(el,live=>refreshCurrent(s,live))
   return s.render()
  }
  if(s.saving)return
  if(s.unverified&&!['skip','prev','list'].includes(cmd)){
   s.showError('请先核对未确认的保存结果。');return
  }
  if(cmd==='refresh')return s.load({refresh:true})
  if(cmd==='semantic')return s.run(el,live=>semantic(s,live))
  if(cmd==='filter'||cmd==='clear'){s.listPosition=null;s.filter=value||'all';s.page=1;return s.render()}
  if(cmd==='page'){s.listPosition=null;s.page+=Number(value);return s.render()}
  if(cmd==='open'||cmd==='continue')rememberList(s,op)
  if(cmd==='continue')return progress(s)
  if(cmd==='open'){s.order=s.stats.buckets[s.filter].map(r=>r.item.n);return select(s,Number(value))}
  if(cmd==='side'){
   if(s.side!==value){s.side=value;s.started=performance.now();s.render('[data-pair="'+op+'"]')}
   return
  }
  if(!['skip','prev','list'].includes(cmd)||!discard(s))return
  s.unverified=null
  s.advance(cmd==='list'?0:cmd==='prev'?-1:1)
 }
 modal.addEventListener('click',e=>{
  const el=e.target.closest('[data-pair]')
  if(el&&!el.disabled)action(el.dataset.pair,el)
 },options)
 box.onchange=e=>{
  if(e.target.id==='pairTurn'&&s.unverified){e.target.value=String(s.turn);return}
  if(e.target.id==='pairTurn'&&!s.saving){s.turn=Number(e.target.value);s.started=performance.now();s.render('#pairTurn')}
 }
 modal.addEventListener('keydown',e=>{
  if(!e.altKey||!['ArrowLeft','ArrowRight'].includes(e.key)||!s.player)return
  e.preventDefault();action(e.key==='ArrowLeft'?'side:a':'side:b')
 },options)
}
export async function open(ctx,range,mode,control){
 if(!supports(range.metric)||!range.items.length||range.delta&&mode!=='resume'||ctx.pairs)return
 const scope=range.items.map(({cell:{item}})=>({n:item.n,id:rowId(item)}))
 if(new Set(scope.map(x=>x.id)).size!==scope.length)throw Error('清单存在重复题次，请重新核对报告。')
 const s={scope,ctx,version:range.snapshot.version,path:location.hash,originState:history.state,
  edits:new Map(),positions:new Map(),filter:'all',page:1,order:scope.map(x=>x.n),serial:0,inList:true,
  position:position(ctx,control)}
 const last=previous(s)
 if(mode==='resume'&&(!last||range.delta&&!last.pending))return
 if(mode==='resume')s.position=last.position
 // 中断恢复仅供对照。题次、指纹、原投递或版本范围不符，仍由原报告确认差异。
 if(range.delta&&(range.delta.order||range.delta.version||range.delta.added.length||range.delta.removed.length))return
 const changed=range.delta?.changed||[]
 const guard=changed.length?'<div class="pr-warn" role="alert">第 '+changed.join('、')+' 题依据已更新。当前仅可复查，请返回原报告查看差异并确认清单后再保存或导出。'+button('back','返回核对差异')+'</div>':''
 dialog('同题双侧复听与人工补证',guard+'<div id="pairNotice" role="status" hidden></div><div id="pairBox" class="ix"></div>','pr-dialog')
 s.box=modal.querySelector('#pairBox');s.notice=modal.querySelector('#pairNotice')
 s.alive=()=>ctx.alive()&&ctx.pairs&&modal.open&&s.box.isConnected&&location.hash===s.path
 s.reset=keep=>{
  s.serial++;s.saving=false;s.box.inert=false
  if(!keep){s.player?.close();s.player=null}
  s.dispose?.();s.dispose=null
  s.notice.hidden=true;s.notice.className=''
  modal.scrollTop=0
 }
 s.render=focus=>view(s,focus)
 s.advance=delta=>{
  const n=delta?s.order[s.order.indexOf(s.n)+delta]:null
  if(s.loaded.length!==s.scope.length)return s.load({next:n})
  if(n)select(s,n)
  else{s.inList=true;s.render()}
 }
 s.showError=message=>{
  s.notice.className='pr-alert'
  s.notice.innerHTML=esc(message)+' '+button('check','核对最新依据')
  s.notice.hidden=false
  modal.scrollTop=0
 }
 s.run=async(el,operation,write=false)=>{
  if(s.saving||el?.disabled||write&&ctx.range?.delta)return
  // 同一题内也可能先点读取历史、再检查依据或保存。只允许最后一次操作更新表单。
  const seq=++s.serial,live=()=>s.alive()&&s.serial===seq
  if(el)el.disabled=true
  if(write){
   s.saving=true;s.box.inert=true;checkpoint(s)
   s.notice.hidden=false;s.notice.className=''
   s.notice.textContent='正在保存并核对本次读回…'
  }
  try{await operation(live)}
  catch(e){if(live())s.showError(e.message)}
  finally{
   if(el)el.disabled=false
   if(live()&&write){s.saving=false;s.box.inert=false;checkpoint(s)}
  }
 }
 wires(s)
 let opened=false
 s.load=async(request={})=>{
  s.request=request
  s.reset()
  s.box.innerHTML='<p role="status">核对原投递与标注选区…</p>'+button('back','返回原报告')
  const seq=s.serial,live=()=>s.alive()&&s.serial===seq
  try{
   const items=s.scope.map(x=>ctx.view.rows[x.n-1])
   const direct=!opened&&!last?.pending&&Number(mode)
   const selected=initialScope(items,direct)
   const links=await readLinks(selected,live)
   if(!live())return
   // 保存回执中断后重新打开时，只补读上次所在题。显式更新整份清单时再取全部项。
   if(request.refresh||!opened&&last?.pending&&!last.open){
    const refresh=request.refresh?items:items.filter(x=>x.n===last.n)
    const check=refresh.flatMap(x=>x.cells.filter(c=>c.done))
    if(check.length&&!await ctx.update(check,true,'summary',live))return
    s.redraw=true
   }
   if(!live())return
   s.links=links
   const loaded=new Set(selected.map(x=>x.n))
   s.loaded=s.scope.filter(x=>loaded.has(x.n))
   const resume=!opened&&last&&(mode==='resume'||mode==='start')
   if(resume){s.initial=new Set(last.initial);s.completed=new Set(last.completed)}
   rebuild(s)
   if(resume&&last.order?.every(n=>s.rows.has(n))&&Object.hasOwn(s.stats.buckets,last.filter)){
    s.filter=last.filter;s.page=last.page;s.listPosition=last.listPosition
    s.order=last.order
    if(last.pending)s.message='上次读回中断。已重新读取服务端证据，请核对当前修订，没有重发。'
    if(!last.inList&&s.rows.has(last.n)){
     opened=true
     return select(s,last.n,last)
    }
   }
   if(request.next)return select(s,request.next)
   if(!opened&&mode==='start'){opened=true;return progress(s)}
   if(!opened&&s.rows.has(Number(mode))){opened=true;return select(s,Number(mode))}
   opened=true;s.inList=true;s.render()
  }catch(e){
   if(live())s.box.innerHTML='<p role="alert">'+esc(e.message)+'</p>'+button('retry','重新读取')+button('back','返回原报告')
  }
 }
 await s.load()
}
