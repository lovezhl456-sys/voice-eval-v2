import {app,$,main,actions,api,button,dialog,modal,esc,options,busy,chip,link,title,go,toast,empty} from '../ui.js'
import {resumeButton} from '../shared/drafts.js'
import {voiceRoutes,modelActions} from '../shared/voice-routes.js'
let modelList=[]
const types={POLICY:'客户策略',JUDGE:'录音裁判'}
export async function roles(rev,back){
 if(!app.admin){main.innerHTML=empty('模型中心需要管理权限','请先解锁当前实例。',button('unlock','管理授权'));return}
 const data=await api('lab')
 if(rev!==app.revision)return
 modelList=data.roles
 const routes=voiceRoutes(app.targets)
 const controls=resumeButton(back)+link(back?'targets/'+back:'targets','语音系统','target')
 if(routes){
  main.innerHTML=title('模型中心','查看两条语音路线的当前配置、连通状态与成功通话数。',controls)+
   modelActions(routes,data.checks,back)+'<p class="small">只有点击「检查连通性」才会探测连接。检查不会发送录音或拨号，连接成功也不能证明已完成通话。</p>'
  return
 }
 const cards=[...app.targets,...modelList]
 main.innerHTML=title('模型中心','配置客户、助手、策略与独立裁判。每次修改生成新版本，已有任务沿用原配置。',controls+button('addRole','添加策略或裁判','add','primary'))+
 `<p class="railNote">连通检查只建立连接或核对网关能力，不发送录音，不拨号。地址连通不代表凭据有效或完成过一通。</p>
 <div class="labGrid gap">${cards.map(c=>{
 const status=data.checks.find(x=>x.id===c.id)
 return `<article class="panel pad"><div class="spread"><h2>${esc(c.name)} · ${esc(c.revision)}</h2>${chip(c.enabled?'已启用':'已停用',c.enabled?'green':'')}</div>
 <p>${types[c.kind]||(c.modes?.includes('LIVE')?'客户或助手':'固定回放')} · ${esc(c.config?.model||c.kind)}</p>
 <p>${esc(status?.status||'参数已登记，未探测')} · 固定任务成功 ${status?.completed||0} 通</p>
 <div class="buttons gap">${c.enabled?button('probe:'+c.id,'检查连通性'):''}
 ${types[c.kind]?button('addRole:'+c.id,'复制新版本')+button('roleState:'+c.id,c.enabled?'停用':'启用'):link(back?'targets/'+back:'targets','管理版本')}</div></article>`
 }).join('')}</div>`+(cards.length?'':empty('尚未接入模型','可先配置本机回声，验证双向音频。',link(back?'targets/'+back:'targets','接入系统')))
}
actions.probe=async id=>{const r=await api('lab/probe/'+id,{});toast(r.message);go(location.hash.slice(1)||'models')}
actions.roleState=async id=>{const t=modelList.find(x=>x.id===id);await api('lab/roles/'+id+'/state',{enabled:!t.enabled});go(location.hash.slice(1)||'models')}
actions.addRole=id=>{
 const prior=modelList.find(x=>x.id===id),config=prior?.config||{}
 dialog('新增独立模型版本',`<form id="roleForm">
 <label>用途<select name="kind">${options(types,prior?.kind)}</select></label>
 <div class="labGrid"><label>名称<input name="name" required maxlength="100" value="${esc(prior?.name)}"></label><label>版本<input name="revision" required maxlength="60" value="${prior?'':'v1'}"></label></div>
 <label>模型地址<input type="url" required name="endpoint" value="${esc(config.endpoint)}" placeholder="http://127.0.0.1:9015/score"></label>
 <label>模型标识<input required name="model" maxlength="100" value="${esc(config.model)}"></label>
 <label>凭据环境变量名（可选）<input name="keyRef" placeholder="VOICE_KEY_…" value="${esc(config.keyRef)}"></label>
 <label>每次调用费用预留 USD<input required type="number" name="reserve" step="0.000001" min="0" max="1000" value="${config.reserve||0}"></label>
 <p>策略接口接收场景目标及最近回答，返回 intent。裁判接收授权片段、量尺和 WAV，返回结论与时间证据。</p>
 <button class="primary">保存模型版本</button></form>`)
 $('#roleForm').onsubmit=e=>{
  e.preventDefault();const {kind,name,revision,reserve,...rest}=Object.fromEntries(new FormData(e.target))
  busy(e.submitter,async()=>{await api('lab/roles',{kind,name,revision,config:{...rest,reserve:Number(reserve)}});modal.close();go(location.hash.slice(1)||'models')})
 }
}
