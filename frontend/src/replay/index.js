import {app,empty,esc,link} from '../ui.js'
import {get,head,path,buildText,valid} from './ui.js'

let active
export function leaveMedia(){active?.abort();active=null}
const group={
 library:['场景库',['library','scene','new','edit','copy','template','import']],
 jobs:['运行记录',['jobs','job','run','call']],
 suites:['回归集合',['suites','suite','freeze']]
}
const load={
 library:()=>import('./library.js'),
 new:()=>import('./editor/index.js'),
 scene:()=>import('./scene.js'),
 jobs:()=>import('./jobs.js'),
 run:()=>import('./review/index.js'),
 suites:()=>import('./regression/index.js'),
 call:()=>import('./origin.js')
}
export function context(root,rev,route){
 leaveMedia()
 const token=active=new AbortController()
 const [piece,search='']=route.split('?')
 const [page='library',id='']=piece?piece.split('~'):[]
 const params=new URLSearchParams(search)
 const live=()=>rev===app.revision&&root.isConnected&&!token.signal.aborted
 const dispose=fn=>token.signal.addEventListener('abort',fn,{once:true})
 return {root,body:root,page,id,params,rev,live,dispose,signal:token.signal}
}
export async function workspace(route,_,rev){
 const root=document.querySelector('#validationBody')
 const ctx=context(root,rev,route)
 const tab=Object.entries(group).find(([,entry])=>entry[1].includes(ctx.page))?.[0]
 if(!tab||ctx.id&&ctx.page!=='template'&&ctx.page!=='call'&&!valid(ctx.id))throw Error('未找到这项合成实验')
 const key=({edit:'new',copy:'new',template:'new',import:'new',job:'jobs',suite:'suites',freeze:'suites'})[ctx.page]||ctx.page
 root.className='mr'
 root.innerHTML='<nav class="mr-tabs" aria-label="重放与回归">'+
  Object.entries(group).map(([k,[label]])=>link(path(k),label,null,k===tab?'selected':'ghost')).join('')+
  '<small data-build>核对执行版本…</small></nav><p class="mr-alert" role="alert" tabindex="-1" data-message hidden></p><div class="mr-body">'+
  head('正在读取实验记录')+'</div>'
 ctx.body=root.querySelector('.mr-body')
 try{
  const [module,info]=await Promise.all([load[key](),get('info')])
  if(!ctx.live())return
  ctx.info=info
  root.querySelector('[data-build]').textContent='本机 '+buildText(info.build)
  await module.render(ctx)
 }catch(error){
  if(ctx.live())ctx.body.innerHTML=empty('无法打开实验',error.message,
   link(location.hash.slice(1),'重新读取','repeat','primary')+link(path('library'),'回到场景库'))
 }
}

export async function single(id,section,rev){
 const [ui,screen]=await Promise.all([import('../ui.js'),import('./review/index.js')])
 if(rev!==app.revision)return
 ui.main.innerHTML=ui.title('单通时间轴','工程实验 · 原始合成投递',link(path('run',id),'重放与回归','repeat','primary'))+
  '<div id="mrSingle" class="mr"><p data-message tabindex="-1" class="mr-alert" hidden></p><div class="mr-body"></div></div>'
 const ctx=context(document.querySelector('#mrSingle'),rev,'run~'+id+'?'+(section?.split('?')[1]||''))
 ctx.single=true
 ctx.body=ctx.root.querySelector('.mr-body')
 ctx.info=await get('info')
 if(ctx.live())await screen.render(ctx)
}
