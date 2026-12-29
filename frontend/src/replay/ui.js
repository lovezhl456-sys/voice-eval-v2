import {api,chip,esc,link,go,options,requestId,toast} from '../ui.js'
import {failed,positive,verdicts} from './labels.js'
import {saveBlob} from '../shared/export.js'

export const get=(path,body)=>api('media/'+path,body)
export const path=(page='',id='',query={})=>{
 const params=new URLSearchParams(Object.entries(query).filter(([,x])=>x!=null&&x!==''))
 return 'validation/media'+(page?'/'+page:'')+(id?'~'+id:'')+(params.size?'?'+params:'')
}
export const to=(page,label,id='',css='secondary',params)=>link(path(page,id,params),label,null,css)
export const btn=(action,label,css='',attr='')=>'<button type="button" data-mr="'+esc(action)+'" class="'+css+'" '+attr+'>'+esc(label)+'</button>'
export const select=(label,name,items,value,attr='')=>'<label>'+esc(label)+'<select name="'+name+'" '+attr+'>'+options(items,value)+'</select></label>'
export const field=(label,name,value,attr='')=>'<label>'+esc(label)+'<input name="'+name+'" value="'+esc(value)+'" '+attr+'></label>'
export const num=(label,name,value,max=3000,min=0)=>field(label,name,value,'type="number" required max="'+max+'" min="'+min+'"')
export const digest=h=>esc(h?.slice(0,10)||'未知')
export const count=n=>n==null?'未知':n.toLocaleString('zh-CN')
export const time=n=>n==null?'未知':count(n)+' ms'
export const frame=n=>n==null?'未观测':'帧 '+n+' · '+time(n*20)
export const status=key=>chip(verdicts[key]||key,positive.includes(key)?'green':failed.includes(key)?'amber':'')
export const stats=entries=>'<div class="mr-stats">'+entries.map(([name,value,unit=''])=>'<div><small>'+esc(name)+'</small><strong>'+esc(value??'未知')+'</strong><small>'+esc(unit)+'</small></div>').join('')+'</div>'
export const head=(label,help='',actions='')=>'<div class="mr-heading"><div><h2>'+esc(label)+'</h2><p>'+esc(help)+'</p></div><div class="buttons">'+actions+'</div></div>'
export const notice=(text,tone='')=>'<p class="mr-note '+tone+'">'+esc(text)+'</p>'
export const nice=row=>'第 '+row.position+' 项 · '+row.column+' 列 · 第 '+row.round+' 遍'
export const stamp=row=>nice(row)+' · '+row.title+' v'+row.revision
export const buildText=b=>b.version+' · '+b.digest.slice(0,10)
export const valid=id=>/^[a-f0-9]{32}$/.test(id||'')
export function writeDraft(key,data){
 try{sessionStorage.setItem('voice.media.'+key,JSON.stringify(data));return true}catch{return false}
}
export function draft(key){
 try{return JSON.parse(sessionStorage.getItem('voice.media.'+key)||'null')}catch{return null}
}
export function forget(key){sessionStorage.removeItem('voice.media.'+key)}
export function failure(ctx,error){
 if(!ctx.live())return
 const banner=ctx.root.querySelector('[data-message]')
 if(banner){banner.hidden=false;banner.textContent=error.message;banner.focus({preventScroll:true})}
 toast(error.message)
}
export function listen(ctx,handler){
 ctx.body.onclick=async event=>{
  const control=event.target.closest('[data-mr]')
  if(!control||control.disabled||!ctx.live())return
  event.preventDefault()
  const action=control.dataset.mr
  ctx.root.querySelector('[data-message]').hidden=true
  control.disabled=true
  try{
   if(action==='back')history.back()
   else if(action.startsWith('file:')){
    const file=await get('export/scene/'+action.slice(5))
    if(ctx.live())saveBlob('合成场景-'+digest(file.digest)+'.json',new Blob([JSON.stringify(file)],{type:'application/json'}))
   }else await handler(action,control)
  }catch(error){failure(ctx,error)}
  finally{if(control.isConnected)control.disabled=false}
 }
}
// 网络重连后沿用原请求号。已提交的输入只取摘要，不把场景或私有内容复制到恢复标记。
export async function submit(ctx,endpoint,payload){
 const data=new TextEncoder().encode(JSON.stringify([endpoint,payload]))
 const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('')
 if(!ctx.live())return null
 const prior=draft('request')
 const id=prior?.key===key?prior.id:requestId()
 writeDraft('request',{id,key})
 const result=await get(endpoint,{...payload,requestId:id})
 if(draft('request')?.id===id)forget('request')
 return result
}
export async function queue(ctx,options){
 const task=await submit(ctx,'jobs',{build:ctx.info.build.digest,scenes:[],mode:'VIRTUAL',suite:null,repeats:1,policy:'ALL',
  prior:null,select:[],capacity:0,...options})
 if(ctx.live())go(path('job',task.id))
}
export function pager(page,canAdvance,route){
 return '<div class="mr-pager buttons">'+(page>0?link(route(page-1),'上一页','back'):'')+'<span>第 '+(page+1)+' 页</span>'+
  (canAdvance?link(route(page+1),'下一页'):'')+'</div>'
}
