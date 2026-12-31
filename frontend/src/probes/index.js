import {main,toast} from '../ui.js'
import {isCurrent,openTab,onSuspend,persist,mark} from '../workspace/index.js'
import {read,btn} from './common.js'
import {addresses,addressEditor} from './targets.js'
import {flows,editor} from './flows/index.js'
import {records,detail} from './records/index.js'
import {dial,task} from './single.js'
import {plans,planEditor,log} from './plans/index.js'

const pages={probes:records,probeCall:detail,probeTargets:addresses,probeTarget:addressEditor,probeFlows:flows,probeFlow:editor,
 probeDial:dial,probeTask:task,probePlans:plans,probePlan:planEditor,probeLog:log}
const menu={probes:'通话记录',probeFlows:'固定流程',probePlans:'定期任务',probeTargets:'拨测地址'}
const parent={probeCall:'probes',probeFlow:'probeFlows',probeTarget:'probeTargets',probePlan:'probePlans',probeLog:'probePlans'}
export async function probePage(tab,rev){
 const [key,id,section]=tab.path.split('/')
 const cleanup=[],controller=new AbortController()
 const alive=()=>isCurrent(tab,rev)&&!controller.signal.aborted
 const available=parent[key]||key
 main.innerHTML='<div class="probes"><div class="p-menu">'+Object.entries(menu).map(([k,l])=>btn('go:'+k,l,'ghost '+(available===k?'here':''))).join('')+
  '<span></span>'+btn('requests','执行监测','ghost','wave')+'</div><div class="p-warning" role="alert" hidden></div><div data-body><p>正在读取…</p></div></div>'
 const root=main.querySelector('.probes'),body=root.querySelector('[data-body]'),alert=root.querySelector('[role=alert]')
 const ctx={root,body,tab,rev,id,section,data:tab.data,alive,signal:controller.signal,read:path=>read(path,controller.signal),
  cleanup:f=>cleanup.push(f),dirty:value=>mark(value,tab),persist,
  notify(text){if(!alive())return;alert.textContent=text;alert.hidden=!text},
  async run(fn,b){
   if(b?.disabled||!alive())return
   if(b)b.disabled=true
   ctx.notify('')
   try{await fn()}catch(e){if(alive()){ctx.notify(e.message);toast(e.message)}}
   finally{if(b)b.disabled=false}
  }}
 onSuspend(()=>{controller.abort();for(const fn of cleanup)fn()})
 root.addEventListener('click',e=>{
  const b=e.target.closest('[data-p]')
  if(!b||!root.contains(b))return
  const [action,arg,extra]=b.dataset.p.split(':')
  if(action==='go')return openTab(arg)
  if(action==='requests')return openTab('probeTask')
  if(action==='new')return openTab(arg,{fresh:true})
  if(action==='task')return openTab('probeTask/'+arg)
  if(action==='call')return openTab('probeCall/'+arg)
  if(action==='log')return openTab('probeLog/'+arg)
  if(action==='dial')return openTab('probeDial',{fresh:true,data:{preset:ctx.preset?.(arg)||{}}})
  // 选行和面板切换由视图代次保护，不应因禁用焦点按钮而打断键盘顺序。
  if(ctx.action)ctx.run(()=>ctx.action(action,arg,b,extra),['pick','panel','seek'].includes(action)?null:b)
 })
 if(pages[key])await pages[key](ctx)
 else if(alive())ctx.notify('找不到此拨测页面')
}
