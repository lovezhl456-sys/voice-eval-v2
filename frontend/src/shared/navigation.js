import {read,store} from '../workspace/storage.js'
import {isProbe} from '../workspace/routes.js'
import {app,$,icon,manualAccess} from '../ui.js'

const labels={
 home:'总览',probes:'固定流程拨测',labels:'语料标注',library:'用例库',bench:'公开基准',sets:'回归集',
 new:'新建评测',jobs:'评测任务',regression:'回归计划',validation:'专项验证',
 insight:'评测分析',compare:'对比与验收',issues:'问题追踪',trends:'版本趋势',calls:'通话记录',blind:'盲评校准',
 duplex:'双 AI 对练',live:'实时对话',hear:'录音裁判',study:'对练与裁判报告',
 targets:'语音系统',models:'模型中心',phone:'电话接入',replay:'弱网复演'
}
const details={
 report:['jobs','评测报告'],listen:['jobs','同题复听'],trace:['calls','全链路时间轴'],endpoint:['labels','判停策略分析']
}
const groups=()=>[
 ['library','用例与基准',['library','bench','sets']],
 ['jobs','评测执行',['new','jobs','regression',...(app.admin?['probes']:[]),...(app.admin?['validation']:[])]],
 ['wave','分析与验收',[...(app.admin?['insight']:[]),'compare',...(app.trends?['issues','trends']:[]),'calls','blind']],
 ['ear','对练与裁判',['duplex','live','hear','study']],
 ['gear','系统设置',['targets','models','phone','replay']]
]
const key='voice-menu-open'
export function navigation(path){
 if(isProbe(path))path='probes'
 const [selected,title]=Object.hasOwn(details,path)?details[path]:[path,Object.hasOwn(labels,path)?labels[path]:'原始记录']
 const menu=groups()
 const current=menu.find(([,,items])=>items.includes(selected))
 const open=current?.[0]??read(key)??'jobs'
 const item=(id,symbol='')=>`<a href="#${id}" ${id===selected?'aria-current="page"':''}>
  ${symbol?icon(symbol,19):''}${labels[id]}${id==='library'&&app.samples.length?'<small>'+app.samples.length+' 题</small>':''}</a>`
 const nav=$('#nav')
 const focus=nav.contains(document.activeElement)
 nav.innerHTML=item('home','home')+item('labels','annotate')+menu.map(([id,name,items])=>
  `<details name="workspace-menu" data-category="${id}" ${id===open?'open':''} ${id===current?.[0]?'class="selected"':''}>
   <summary>${icon(id,19)}${name}</summary><div>${items.map(k=>item(k)).join('')}</div>
  </details>`).join('')
 // 旧版浏览器可能忽略 details 的 name 属性。关闭其余分组，并忽略换页时旧节点的事件。
 for(const group of nav.querySelectorAll('details'))group.ontoggle=()=>{
  if(!group.isConnected)return
  if(group.open)for(const other of nav.querySelectorAll('details[open]'))if(other!==group)other.open=false
  store(key,nav.querySelector('details[open]')?.dataset.category||'')
 }
 const active=nav.querySelector('a[aria-current]')
 if(focus)active?.focus({preventScroll:true})
 active?.scrollIntoView({block:'nearest'})
 $('#category').textContent=current?.[1]||'工作台'
 $('#section').textContent=title
 document.title=title+' · 语音评测工作台'
 $('#access').textContent=app.admin?'管理权限已启用':'普通访问'
 $('#unlock').hidden=app.admin&&!manualAccess()
 $('#unlock').textContent=app.admin?'退出管理':'管理授权'
}
