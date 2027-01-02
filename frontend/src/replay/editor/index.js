import {esc,go,toast} from '../../ui.js'
import {btn,draft,field,forget,get,head,listen,notice,num,path,select,submit,to,writeDraft} from '../ui.js'
import {protocols} from '../labels.js'
import {planSummary,schedule} from '../plan.js'
import {blank,event,fault,signal,template,templates} from './templates.js'
import {faultRow,inputRow,normalize} from './rows.js'

function settings(s,name){
 return `<div class="mr-filters mr-settings">
  ${field('名称','title',name,'maxlength="120" placeholder="给场景命名" required')}
  ${select('接入方式','protocol',protocols,s.protocol)}
  ${select('停止方式','stop',{WINDOW:'固定观察窗',REPLY:'接话 · 最多再采 20 秒'},s.stop)}
  ${num('输入帧数','frames',s.frames,3000,1)}${num('标记 ms','cueMs',s.cueMs,60000)}
  ${num('固定种子','seed',s.seed,Number.MAX_SAFE_INTEGER)}
  ${select('时序规则','rules',{'audio-9.2':'audio-9.2','audio-9.1':'audio-9.1'},s.rules)}
 </div>`
}
function newRow(s,type){
 const last=s.events.at(-1)
 if(type==='faults')return fault(s)
 if(!last)return event('START')
 const opens=['DONE','CANCEL','REPLACE','TURN'].includes(last.kind)
 const id=opens?Math.max(...s.events.map(e=>e.generation))+1:last.generation
 return event(opens?'START':'AUDIO',last.frame+(last.kind==='AUDIO'?1:0),id,last.turn)
}
function editList(s,action,type,i,n){
 if(action==='segment'){s.events[type].signal.push(signal());return}
 if(action==='cut'){s.events[type].signal.splice(i,1);return}
 const rows=s[type]
 if(action==='add')rows.push(newRow(s,type))
 if(action==='remove')rows.splice(i,1)
 if(action==='duplicate')rows.splice(i+1,0,structuredClone(rows[i]))
 if(action==='up'||action==='down'){
  const target=i+(action==='up'?-1:1)
  if(target>=0&&target<rows.length)rows.splice(target,0,rows.splice(i,1)[0])
 }
 rows.forEach((r,index)=>r.order=index+1)
}
function renderList(s,key){
 const rows=s[key]
 const describe=key==='events'?inputRow:faultRow
 return rows.length?'<ol class="mr-rows">'+rows.map((r,i)=>describe(r,i,s)).join('')+'</ol>':
  '<p class="mr-quiet">'+(key==='events'?'还没有事件。先添加回答开始，再添加音频包，最后添加回答结束。':'不注入异常，按原始输入运行。')+'</p>'
}
function reviseField(s,control){
 const shell=control.closest('[data-type]')
 const item=shell?s[shell.dataset.type][shell.dataset.index]:s
 const part=control.closest('[data-part]')
 const target=part?item.signal[part.dataset.part]:item
 const key=control.name
 const value=control.type==='checkbox'?control.checked:control.type==='number'?control.valueAsNumber:control.value
 if(!Object.hasOwn(target,key))return false
 target[key]=value
 if(key==='kind'){
  if(value==='AUDIO'&&!item.signal.length)item.signal=[signal()]
  if(!['AUDIO','BAD_AUDIO'].includes(value)){item.signal=[];item.fragment=item.alias=false}
  if(value==='TURN'){item.turn++;item.generation=0}
 }
 if(key==='protocol'&&value!=='FISH')for(const e of s.events)e.alias=e.fragment=false
 if(shell?.dataset.type==='faults'){
  if(key==='effect'&&item.amount===0)item.amount=1
  normalize(item)
 }
 return ['kind','protocol','effect'].includes(key)
}
export async function render(ctx){
 const {page,id,body}=ctx
 const parent=['edit','copy'].includes(page)?await get('scenes/'+id):null
 if(!ctx.live())return
 const base=parent?.body
 const route=page+(id?'~'+id:'')
 const revise=page==='edit'
 const fromFile=page==='import'
 const original=base||(page==='template'?template(id):fromFile?draft('import'):blank())
 if(!original)throw Error('导入草稿已过期，请在场景库重新选择文件')
 const title=parent?parent.entry.title+(revise?'':' · 副本'):fromFile?'导入的合成场景':page==='template'?templates[id][0]:''
 const saved=draft('editor')
 const restore=saved?.route===route&&(ctx.params.has('draft')||history.state?.mediaEditing)
 let s=structuredClone(restore?saved.scene:original),name=restore?saved.title:title
 let epoch=0,plan=null,pending=false,undo=null
 const caption=revise?'保存新修订':parent?'另存为变体':'保存场景'
 const back=parent?to('scene','返回原修订',id,'ghost'):to('library','返回场景库','','ghost')
 const entry=()=>`<section class="panel">
   ${head(revise?'编辑修订':parent?'创建变体':fromFile?'核对导入内容':'编辑场景',
     parent?'基于「'+parent.entry.title+'」v'+parent.entry.revision+'，已保存的内容保持不变。':'源信号由本地产生。包长按源采样率填写，频率为 0 时产生恒定幅值。',back)}
   <div data-draft>${restore?notice('已恢复本页未提交的修改。'):saved?notice('当前还有一份未提交的草稿。开始修改前可先回场景库继续编辑。','warn'):''}</div>
   ${settings(s,name)}
  </section>
  <section class="panel">
   ${head('输入事件','帧从 0 开始，每帧 20 ms。按帧和帧内位置执行，同一位置按序号执行。代次 0 表示未编号。',btn('add:events','添加事件','secondary'))}
   <div id="mrEvents">${renderList(s,'events')}</div></section>
  <section class="panel">
   ${head('组合异常','按序号依次作用于上一步的结果。包号始终指向原始清单，帧范围包含两端。',btn('add:faults','添加异常'))}
   <div id="mrFaults">${renderList(s,'faults')}</div></section>`
 body.innerHTML=`<form id="mrEditor"><div data-editor>${entry()}</div>
  <section class="panel" id="mrPreview" tabindex="-1" hidden></section>
  <div class="mr-toolbar"><span data-dirty aria-live="polite">尚未校验</span><div class="buttons">
   ${btn('reset','放弃修改','ghost')}${btn('undo','撤销放弃','ghost','hidden')}
   ${btn('preview','校验并查看投递计划')}${btn('save',caption,'primary','disabled')}</div></div></form>`
 const form=body.querySelector('form'),editor=form.querySelector('[data-editor]')
 const preview=form.querySelector('#mrPreview'),save=form.querySelector('[data-mr=save]'),note=form.querySelector('[data-dirty]')
 const undoButton=form.querySelector('[data-mr=undo]')
 const clearPlan=()=>{
  plan=null;preview.hidden=true;save.disabled=true
 }
 const invalidate=()=>{
  epoch++;clearPlan()
  history.replaceState({...history.state,mediaEditing:true},'')
  const ok=writeDraft('editor',{scene:s,route,title:name})
  note.textContent=ok?'未提交 · 已暂存本页草稿':'草稿过大，请在离开前保存'
 }
 function paint(type,index,key){
  const el=form.querySelector(type==='events'?'#mrEvents':'#mrFaults')
  const prev=el.querySelector('ol')?.scrollTop||0
  el.innerHTML=renderList(s,type)
  const list=el.querySelector('ol')
  if(list)list.scrollTop=prev
  if(index!=null)list?.querySelector(`[data-index="${index}"] [name="${key}"]`)?.focus()
 }
 form.oninput=e=>{
  const target=e.target
  if(!target.name)return
  if(target.name==='title')name=target.value
  else if(reviseField(s,target)){
   const row=target.closest('[data-index]')
   if(row)paint(row.dataset.type,row.dataset.index,target.name)
   else{paint('events');paint('faults')}
  }
  invalidate()
 }
 form.onsubmit=e=>{e.preventDefault();form.querySelector('[data-mr=preview]').click()}
 listen(ctx,async (action,control)=>{
  if(pending)return
  const [op,k,index]=action.split(':')
  if(k){
   const part=op==='cut'||op==='segment'
   const type=part?'events':k
   const n=s[type].length
   if(!part&&['add','duplicate'].includes(op)&&n>=(k==='events'?4096:32))throw Error('已达到该类操作的上限')
   const idx=Number(index)
   editList(s,op,k,idx)
   paint(type,part?Number(k):op==='add'?n:op==='up'?idx-1:['down','duplicate'].includes(op)?idx+1:idx,type==='events'?'kind':'effect')
   invalidate();return
  }
  if(op==='reset'||op==='undo'){
   if(op==='reset'){
    undo={s,name};s=structuredClone(original);name=title;undoButton.hidden=false
    if(draft('editor')?.route===route)forget('editor')
    epoch++;clearPlan();note.textContent='已还原输入，原修订未改动'
   }else if(undo){
    s=undo.s;name=undo.name;undo=null;undoButton.hidden=true;invalidate()
   }
   editor.innerHTML=entry()
   return
  }
  if(!form.reportValidity())return
  const stamp=epoch
  if(op==='preview'){
   // 重验开始时即撤销上一次结果，只有当前草稿成功渲染后才允许保存。
   clearPlan()
   note.textContent='正在校验…'
   const focus=document.activeElement
   let response
   try{response=await get('preview',s)}
   catch(error){
    if(!ctx.live()||stamp!==epoch)return
    note.textContent='校验失败，请重新校验'
    throw error
   }
   if(!ctx.live()||stamp!==epoch)return
   preview.innerHTML=head('核对投递计划',response.loopRestrictions.length?'支持虚拟时钟':'支持虚拟时钟和本机协议回环')+
    planSummary(s,response,base)+schedule(response,true)
   plan=response
   preview.hidden=false;note.textContent='校验完成 · '+response.actual.length+' 项';save.disabled=false
   // 校验按钮被临时禁用时，浏览器可能把焦点退回 body。用户已经移到其他控件则不抢焦点。
   const current=document.activeElement
   if(current===focus||(focus===control&&current===document.body)){
    preview.focus({preventScroll:true});preview.scrollIntoView({block:'start'})
   }
  }
  if(op==='save'&&plan){
   pending=true;editor.inert=true
   try{
    const record=await submit(ctx,'scenes',{title:name,scene:s,parent:parent?.entry.id||null,revise})
    if(!ctx.live()||stamp!==epoch)return
    if(draft('editor')?.route===route)forget('editor')
    if(fromFile)forget('import')
    toast('已保存 v'+record.revision)
    go(path('scene',record.id))
   }finally{pending=false;editor.inert=false}
  }
 })
}
