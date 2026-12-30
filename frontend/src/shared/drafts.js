import {app,esc,link} from '../ui.js'
import {read as loadDraft,store,remove} from '../workspace/storage.js'
import {mark} from '../workspace/index.js'

// 只在当前标签页暂存明确列出的字段。凭据、文件和授权选项不进入草稿。
export function bindDraft(form,key,names,{version='',refresh=()=>{}}={}){
 const tab=app.workTab
 const storageKey='voice-edit:'+location.pathname+':'+(tab?.id||'')+JSON.stringify(key)
 function pending(added){
  if(!tab)return
  const keys=new Set(tab.data.localDrafts)
  if(added)keys.add(storageKey)
  else keys.delete(storageKey)
  tab.data.localDrafts=[...keys]
  mark(keys.size>0,tab)
 }
 const fields=names.map(name=>form.elements.namedItem(name)).filter(Boolean)
 const read=()=>Object.fromEntries(fields.map(el=>[el.name,el.type==='checkbox'?el.checked:el.value]))
 const original=read()
 let previous=null
 try{previous=JSON.parse(loadDraft(storageKey))}catch{}
 if(previous)pending(true)
 const hint=document.createElement('div')
 hint.className='draftHint'
 hint.hidden=true
 form.prepend(hint)
 const clear=()=>{
  remove(storageKey);pending(false)
  hint.hidden=true
  previous=null
 }
 const fill=values=>{
  for(const el of fields){
   if(!Object.hasOwn(values,el.name))continue
   if(el.type==='checkbox')el.checked=values[el.name]
   else el.value=values[el.name]
  }
  refresh()
 }
 const status=text=>{
  hint.hidden=false
  hint.innerHTML='<span>'+esc(text)+'</span><button class="text" type="button">放弃草稿</button>'
  hint.querySelector('button').onclick=()=>{
   if(!window.confirm('放弃未保存的输入，恢复到原有内容？'))return
   fill(original);clear()
  }
 }
 const cache=()=>{
  const values=read()
  if(JSON.stringify(values)===JSON.stringify(original)){clear();return}
  try{
   pending(true)
   if(!store(storageKey,JSON.stringify({values,version})))throw Error()
   if(hint.hidden)status('未提交 · 已暂存在本标签页')
  }catch{status('无法暂存，请先保存再离开')}
 }
 const stale=previous&&previous.version!==version
 if(previous){
  if(stale){
   const fieldset=document.createElement('fieldset')
   fieldset.className='draftConflict';fieldset.disabled=true
   while(hint.nextSibling)fieldset.append(hint.nextSibling)
   form.append(fieldset)
   hint.hidden=false
   hint.innerHTML='<span>保存版本已更新。下方显示当前版本，请先核对旧草稿。</span><details><summary>查看旧草稿</summary><pre>'+
    esc(JSON.stringify(previous.values,null,2))+'</pre></details><button type="button">恢复草稿后编辑</button><button type="button">使用当前版本</button>'
   const [restore,discard]=hint.querySelectorAll('button')
   restore.onclick=()=>{fieldset.disabled=false;fill(previous.values);status('已恢复旧草稿，请核对后保存');cache()}
   discard.onclick=()=>{fieldset.disabled=false;clear()}
  }else{
   fill(previous.values)
   status('已恢复本标签页草稿 · 尚未提交')
  }
 }
 function changed(event){
  if(fields.includes(event.target)){cache();refresh()}
 }
 form.addEventListener('input',changed)
 form.addEventListener('change',changed)
 return {clear,cache,detach(){
  form.removeEventListener('input',changed)
  form.removeEventListener('change',changed)
  const group=form.querySelector('.draftConflict')
  if(group)group.replaceWith(...group.childNodes)
  hint.remove()
 }}
}

// 补充配置时在地址中只携带站内返回路径，不携带表单内容。
export function resumePath(source){
 if(!source)return ''
 const route=decodeURIComponent(source)
 return /^(duplex|live|hear)(\/[a-zA-Z0-9_%-]+)?$/.test(route)?route:''
}
export function resumeButton(source){
 const path=resumePath(source)
 if(!path)return ''
 const label={duplex:'返回对练',live:'返回实时对话',hear:'返回录音裁判'}
 return link(path,label[path.split('/')[0]],'back')
}
