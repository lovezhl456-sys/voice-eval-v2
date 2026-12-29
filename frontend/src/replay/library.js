import {date,empty,esc,go,rows} from '../ui.js'
import {btn,digest,draft,field,get,head,listen,pager,path,select,status,to,writeDraft} from './ui.js'
import {protocols,verdicts,effects} from './labels.js'
import {templates} from './editor/templates.js'

function catalogue(cards){
 if(!cards.length)return empty('没有符合条件的场景','调整筛选项，或用一个合成模板开始。',to('library','清除筛选')+to('new','从空白创建','','primary'))
 return rows(['场景与修订','接入方式','输入','异常','最近一次','操作'],cards.map(({entry:v,frames,events,effects:list,outcome,run})=>
  `<tr data-row-key="${v.id}"><td>${to('scene',v.title,v.id,'text')} <small>v${v.revision}${v.latest?'':' · 历史'}</small>
    <small>${v.origin?'实到记录':v.parent?'来自父修订':'合成输入'} · ${date(v.created)} · ${digest(v.fingerprint)}</small></td>
   <td>${protocols[v.protocol]}</td><td>${events} 个事件<small>输入 ${frames*20} ms</small></td>
   <td>${list.length?list.slice(0,3).map(e=>esc(effects[e])).join('、')+(list.length>3?' 等 '+list.length+' 项':''):'原样'}</td>
   <td>${run?'<a href="#'+path('run',run)+'">'+status(outcome)+'</a>':'未运行'}</td>
   <td><div class="buttons">${to('scene','查看与运行',v.id,'text')}${to('copy','复制',v.id,'text')}${btn('file:'+v.id,'导出','text')}</div></td></tr>`).join(''))
}
export async function render(ctx){
 const {body,params}=ctx
 const page=Math.max(0,Number(params.get('page'))||0)
 const filters=Object.fromEntries(['protocol','effect','revision','outcome'].map(k=>[k,params.get(k)||'']))
 const data=await get('library?'+new URLSearchParams({...filters,page,revision:filters.revision||0}))
 if(!ctx.live())return
 const saved=draft('editor')
 body.innerHTML=`<section class="panel">${head('合成场景','只保存信号参数和事件次序。原修订始终保留。',
  btn('import','导入合成文件')+to('new','从空白创建','','primary'))}
  <input type="file" accept="application/json,.json" hidden id="mrFile">
  ${saved?.route&&/^([a-z]+)(~[a-z0-9]+)?$/.test(saved.route)?'<div class="mr-note">本页有未保存的修改 '+to(...resume(saved))+'</div>':''}
  <div class="mr-templates">${Object.entries(templates).map(([id,[name,hint]])=>'<a href="#'+path('template',id)+'"><b>'+name+'</b><span>'+hint+'</span></a>').join('')}</div>
  </section>
  <section class="panel"><form class="mr-filters">${select('协议','protocol',{'':'全部',...protocols},filters.protocol)}
  ${select('异常类型','effect',{'':'全部',...effects},filters.effect)}
  ${field('修订','revision',filters.revision,'type="number" min="1" placeholder="全部"')}
  ${select('最近状态','outcome',{'':'全部',NONE:'未运行',...verdicts},filters.outcome)}
  <button class="primary">筛选</button>${to('library','清除','','ghost')}</form>
  ${catalogue(data)}${pager(page,data.length===40,n=>path('library','',{...filters,page:n}))}</section>`
 body.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  go(path('library','',Object.fromEntries(new FormData(e.currentTarget))))
 }
 const input=body.querySelector('#mrFile')
 input.onchange=async()=>{
  const file=input.files?.[0];input.value=''
  if(!file)return
  try{
   if(file.size>1600000)throw Error('导入文件超过 1.6 MB')
   const scene=await get('import',JSON.parse(await file.text()))
   if(!ctx.live())return
   if(!writeDraft('import',scene))throw Error('当前浏览器无法暂存导入内容，请先保存未提交的草稿')
   go(path('import'))
  }catch(error){
   if(ctx.live()){
    const alert=ctx.root.querySelector('[data-message]')
    alert.hidden=false;alert.textContent=error instanceof SyntaxError?'无法解析，请使用合成场景 JSON 文件':error.message
    alert.focus()
   }
  }
 }
 listen(ctx,action=>{if(action==='import')input.click()})
}
function resume(saved){
 const [page,id]=saved.route.split('~')
 return [page,'继续编辑「'+(saved.title||'未命名')+'」',id,'text',{draft:1}]
}
