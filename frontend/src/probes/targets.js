import {esc,btn,field,choose,check,title,note,code,boxList,post,chip,pair,number} from './common.js'
import {openTab,rename,retarget,source,persist,mark,backToSource} from '../workspace/index.js'
const protocols={SIP_UDP:'SIP / UDP',SIP_TCP:'SIP / TCP（需网关）',SIP_TLS:'SIP / TLS（需网关）',DIRECT:'服务直连（需适配器）'}
const codecs={PCMA:'PCMA · G.711 A 律',PCMU:'PCMU · G.711 μ 律',OPUS:'Opus（未开通）'}
const defaults=()=>({name:'',ip:'',port:5060,extension:'',environment:'测试',lineRevision:'',protocol:'SIP_UDP',codec:'PCMA',mediaIp:'',enabled:true})
function lineInfo(line){
 return '<dl class="p-facts">'+pair('线路',line.name)+pair('本机绑定',line.bind)+pair('宣告地址',line.advertise)+pair('主叫身份',line.caller)+
  pair('本机 RTP',line.rtpPort)+pair('时长上限',line.maxMs/1000+' 秒')+'</dl>'
}
export async function addresses(ctx){
 const [rows,lines]=await Promise.all([ctx.read('targets'),ctx.read('lines')])
 if(!ctx.alive())return
 ctx.preset=i=>({target:rows[i].target.id+'/'+rows[i].target.revision})
 ctx.action=(a,i)=>{if(a==='edit')openTab('probeTarget/'+rows[i].target.id)}
 ctx.body.innerHTML=title('拨测地址','每通使用登记的目的地址。保存和核对只检查本地配置。',btn('new:probeTarget','新增地址','primary','add'))+
  '<section class="panel"><div class="panelHead"><h2>已登记系统 · '+rows.length+'</h2><small>电话链路 · 直拨</small></div>'+
  (rows.length?boxList(['系统 / 修订','目的地址','协议 / 编码','线路状态','操作'],rows.map(({target:t,blocked,impacted},i)=>
   '<tr><td><b>'+esc(t.name)+'</b> · v'+t.revision+'<small>'+esc(t.environment)+'</small></td><td>'+code(t.uri)+'<small>媒体 '+esc(t.mediaIp)+'</small></td>'+
   '<td>'+esc(protocols[t.protocol])+'<small>'+esc(t.codec)+'</small><small>'+esc(lines.options[t.lineRevision||lines.revision]?.name||'线路已变更')+'</small></td><td>'+(blocked?chip(blocked,'amber'):chip('可预检','green'))+
   '<small>'+impacted+' 项启用计划</small></td><td>'+btn('edit:'+i,'修改','text')+(blocked?'':btn('dial:'+i,'试拨一通','text','phone'))+'</td></tr>').join('')):
   '<div class="p-empty"><h2>添加第一套被测系统</h2><p>填写 IP 和端口，或粘贴 SIP 地址。可以在同一地址登记多个分机。</p>'+btn('new:probeTarget','填写地址','secondary','target')+'</div>')+'</section>'+
   '<section class="panel pad"><h2>本机出局线路</h2>'+Object.values(lines.options).map(lineInfo).join('')+note('同一线路只发送 SIP/UDP 和 PCMA 或 PCMU。未登记为许可范围的地址可保存，不能执行。需要注册、认证或其他协议时，先接入已配置的网关。')+'</section>'
}
export async function addressEditor(ctx){
 const {data,id,body}=ctx
 const [list,lines]=await Promise.all([ctx.read('targets'),ctx.read('lines')])
 if(!ctx.alive())return
 const row=list.find(x=>x.target.id===id)
 if(id&&!row)throw Error('此地址不存在')
 const t=row?.target
 const f=data.form??={...defaults(),...t,baseRevision:t?.revision}
 f.lineRevision||=lines.revision
 const options=Object.fromEntries(Object.entries(lines.options).map(([k,line])=>[k,line.name+' · 主叫 '+line.caller]))
 if(!options[f.lineRevision])options[f.lineRevision]='原线路不可用，请重新选择'
 if(!data.uriInput)data.uriInput=''
 rename(t?'地址 · '+t.name+' v'+t.revision:'新增拨测地址')
 const render=()=>{
  body.innerHTML=title(t?'修改拨测地址':'新增拨测地址','分机留空时使用 IP 直拨，绝不填入本机分机。')+
  '<div class="p-sheet"><section class="panel pad"><div class="p-two">'+field('name','系统名称',f.name,'maxlength="100"')+field('environment','环境',f.environment)+'</div>'+
  '<div class="p-attach">'+field('uriInput','粘贴 SIP 地址',data.uriInput,'placeholder="sip:3101@192.0.2.35:5060"')+btn('parse','拆分核对')+'</div>'+
  '<div class="p-three">'+field('ip','目标 IPv4',f.ip)+field('port','SIP 端口',f.port,'type="number" min="1" max="65535"')+field('extension','分机（可选）',f.extension)+'</div>'+
  '<div class="p-two">'+choose('protocol','协议',protocols,f.protocol)+choose('codec','媒体编码',codecs,f.codec)+'</div>'+
  choose('lineRevision','出局线路',options,f.lineRevision)+field('mediaIp','允许的媒体 IPv4（留空跟随目标）',f.mediaIp===f.ip?'':f.mediaIp,'placeholder="与目标相同"')+
  check('enabled','启用此地址',f.enabled)+'<div class="buttons end">'+btn('copy','另存新地址','ghost')+btn('save',t?'保存新修订':'保存地址','primary','check')+'</div></section>'+
  '<section class="panel pad"><h2>实际目的地</h2><div data-preview></div><div data-line></div>'+
  (row?note('修改后将暂停 '+row.impacted+' 项相关计划。已发出的通话保留原地址。','amber'):'')+
  (t&&f.baseRevision!==t.revision?note('存在新版 v'+t.revision+' · '+t.uri+'。当前编辑基于 v'+f.baseRevision+'，可以另存。','amber'):'')+
  '<p>登记不会验证对端能否接听，保存后可预检或试拨。</p></section></div>'
  preview()
 }
 function preview(){
  const line=lines.options[f.lineRevision]
  body.querySelector('[data-line]').innerHTML=line?lineInfo(line):note('原线路已停用或发生变更，请选择当前线路。','amber')
  const transfer=f.protocol==='SIP_UDP'&&f.codec!=='OPUS'
  body.querySelector('[data-preview]').innerHTML=note('sip:'+(f.extension?f.extension+'@':'')+(f.ip||'目标 IP')+':'+(f.port||'端口'))+
   (transfer?'':note('此线路缺少对应协议或编码，保存后仍不可拨号。','amber'))
 }
 function collect(){
  const fields=Object.fromEntries(fieldEntries(body))
  data.uriInput=fields.uriInput
  for(const name of ['name','environment','ip','extension','mediaIp','lineRevision','protocol','codec'])f[name]=fields[name]
  f.port=number(fields.port);f.enabled=body.querySelector('[name=enabled]').checked
 }
 function fieldEntries(host){return Array.from(host.querySelectorAll('[name]'),el=>[el.name,el.value])}
 body.oninput=()=>{collect();preview();ctx.dirty(true)}
 ctx.action=async a=>{
  collect()
  if(a==='parse'){
   const uri=data.uriInput
   const d=await post('targets/parse',{uri})
   if(!ctx.alive()||data.uriInput!==uri)return
   Object.assign(f,d);data.uriInput='';render();ctx.dirty(true);return
  }
  if(a==='copy')return openTab('probeTarget',{fresh:true,dirty:true,data:{form:{...f,baseRevision:0,id:null,name:f.name+' · 副本'}}})
  if(a!=='save')return
  if(data.uriInput.trim())throw Error('请先拆分核对粘贴的 SIP 地址，或清空粘贴栏')
  const input=Object.fromEntries([...Object.keys(defaults()),'baseRevision'].map(k=>[k,f[k]]))
  const before=JSON.stringify(f)
  const saved=await post(id?'targets/'+id+'/revisions':'targets',input)
  if(JSON.stringify(f)!==before){ctx.notify('提交期间表单有修改，请核对已保存的地址修订。');return}
  data.form={...saved,baseRevision:saved.revision}
  mark(false,ctx.tab);retarget('probeTarget/'+saved.id,ctx.tab);rename('地址 · '+saved.name+' v'+saved.revision,ctx.tab)
  if(!ctx.alive())return
  const from=source()
  if(!id&&from&&['probeDial','probePlan'].includes(from.path.split('/')[0])){
   const next=from.data.form||from.data.preset||{}
   next.target=saved.id+'/'+saved.revision;from.data.form=next
   persist()
   backToSource()
  }else openTab('probeTargets')
 }
 render()
}
