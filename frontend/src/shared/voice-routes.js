import {esc,chip,button,link,modes} from '../ui.js'

const families=[
 ['JAVA_ATD','主测','Java 语音中控 + ATD + LLM'],
 ['GPT_LIVE','对照','GPT-Live-1.2 + LLM']
]

// 只在已经登记双路线的工作台切换目录。其他安装仍可按原方式接入系统和独立角色。
// 版本按服务端的启用状态、创建时间降序返回。全部停用时保留最新一版的启用入口。
export function voiceRoutes(targets){
 const routes=families.map(([key,role,title])=>{
  const versions=targets.filter(t=>t.voiceRoute===key)
  const enabled=versions.filter(t=>t.enabled)
  return {key,role,title,versions:enabled.length?enabled:versions.slice(0,1)}
 })
 return routes.every(r=>r.versions.length)?routes:null
}

export function routeCards(routes,content){
 return `<div class="grid voiceRoutes">${routes.map(r=>
  `<article class="panel pad voiceRoute" data-voice-route="${r.key}">
   <div class="spread">${chip(r.role,r.key==='JAVA_ATD'?'green':'blue')}${r.versions.length===1?
    chip(r.versions[0].enabled?'已启用':'已停用',r.versions[0].enabled?'green':''):chip(r.versions.length+' 个启用版本')}</div>
   <h2>${r.title}</h2>
   ${r.versions.map(v=>`<section class="routeVersion"><b>${esc(v.name)}</b>
    <small>版本号　${esc(v.revision)}</small>${content(v)}</section>`).join('')}
  </article>`).join('')}</div>`
}

export const systemActions=(routes,admin)=>routeCards(routes,t=>
 `<div class="tags">${t.modes.map(m=>chip(modes[m]||m)).join('')}</div>
  <div class="buttons">${t.enabled?button('choose:'+t.id,'用此版本评测','play'):''}
   ${admin?button('addTarget:'+t.id,'复制为新版本',null,'text')+button('toggle:'+t.id,t.enabled?'停用':'启用',null,'text'):''}</div>`)

export function modelActions(routes,checks,back){
 const status=new Map(checks.map(s=>[s.id,s]))
 return routeCards(routes,t=>{
  const s=status.get(t.id)
  return `<p>${esc(s?.status||'参数已登记，未探测')} · 固定任务成功 ${Number(s?.completed||0)} 通</p>
   <div class="buttons">${t.enabled?button('probe:'+t.id,'检查连通性'):''}
    ${link(back?'targets/'+back:'targets','管理版本','gear','text')}</div>`
 })
}
