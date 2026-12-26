import {api,app,main,esc,icon,empty,link,chip,go} from '../../ui.js'
import {findings,telephoneEvidence} from './evidence.js'
import {mountEvidence} from './panel.js'
import {savedCalls} from './records.js'

const route='validation/phone'
const explanations={
 CLEAN:'对比首包、解码与有效起声的时间。',
 SILENT:'已接通且能解码时，仍需单独核对声音。',
 BAD_FIRST:'查看首个包与首个可解码帧之间的间隔。',
 ORDER:'按 16 位序号核对回绕、回补与重复。',
 AFTER_BYE:'对照媒体帧中的挂断位置与末包。',
 NO_MEDIA:'接通后需另查是否有数据包到达。',
 INVALID:'检查收到的包是否能解码为声音。',
 NO_ACK:'检查发出挂断后是否留有确认。'
}

function sources(checks){
 const tab=(path,label,on)=>`<a class="btn ${on?'selected':'ghost'}" href="#${path}" ${on?'aria-current="page"':''}>${label}</a>`
 return `<div class="spread telSource">
  <div role="group" aria-label="电话验证数据来源">
   ${tab(route,'合成包验证',checks)}${tab(route+'/records','已存电话',!checks)}
  </div>
  <div class="buttons">${link('phone','电话接入','phone','text')}${link('replay','弱网复演','wave','text')}</div>
 </div><div class="telResults"></div>`
}

function renderChecks(root,cases,key){
 const current=cases.find(x=>x.key===key)||cases[0]
 const item=(sample,i)=>{
  const tone=findings(sample.phone[0]).tone
  return `<button type="button" data-check="${esc(sample.key)}" aria-pressed="${sample===current}">
   <small>${String(i+1).padStart(2,'0')}</small>${esc(sample.title)}
   <i class="${tone}" aria-hidden="true"></i></button>`
 }
 root.innerHTML=`<div class="telLayout">
  <section class="panel telList">
   <div class="spread"><h2>验证场景</h2>${chip(cases.length+' 组')}</div>
   <div class="telChoices">${cases.map(item).join('')}</div>
   <button type="button" data-tel-run>${icon('repeat')}重新验证</button>
   <p>本机生成并解析合成包，不拨号，不调用模型。</p>
  </section>
  <section class="panel telDetail"><div class="spread"><h2 data-tel-title></h2>${chip('合成包','blue')}</div>
   <p data-tel-description></p><div data-tel-detail></div>
  </section>
 </div>`
 const buttons=[...root.querySelectorAll('[data-check]')]
 function show(sample){
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.check===sample.key))
  root.querySelector('[data-tel-title]').textContent=sample.title
  root.querySelector('[data-tel-description]').textContent=explanations[sample.key]||''
  mountEvidence(root.querySelector('[data-tel-detail]'),{legs:sample.phone},true)
 }
 for(const [i,b] of buttons.entries())b.onclick=()=>{
  show(cases[i])
  history.replaceState(history.state,'','#'+route+'/check~'+cases[i].key)
 }
 root.querySelector('[data-tel-run]').onclick=()=>go(location.hash.slice(1))
 show(current)
}

async function readCall(root,id,page,alive){
 if(!/^[\w-]{1,64}$/.test(id))throw new Error('请选择有效的电话记录。')
 const call=await api('calls/'+encodeURIComponent(id))
 if(!alive())return
 const evidence=telephoneEvidence(call)
 root.innerHTML=`<section class="panel telDetail">
 <div class="spread"><div><h2>${esc(call.title)}</h2>
  <p>${esc(call.batch)} · ${esc(call.slot)} 版 · 第 ${esc(call.roundNo)} 遍</p></div>
  <div class="buttons">${link(route+'/records~'+page,'电话列表','back')}
  ${link('trace/'+call.id,'全链路时间轴','wave','primary')}</div>
 </div>
 <div data-tel-detail></div></section>`
 mountEvidence(root.querySelector('[data-tel-detail]'),evidence)
}

export async function telephony(id,section,rev){
 const host=main.querySelector('#validationBody')
 const [source,part]=(id||'check').split('~')
 const synthetic=source==='check'
 const page=/^\d{1,5}$/.test(part)?Number(part):0
 const alive=()=>app.revision===rev&&host.isConnected
 host.innerHTML=sources(synthetic)
 const root=host.querySelector('.telResults')
 root.innerHTML='<p role="status">正在核对电话证据…</p>'
 try{
  if(!app.admin&&(synthetic||source==='records')){
   root.innerHTML=empty('需要管理权限','请在页面右上角完成管理授权后再运行验证或读取电话列表。')
   return
  }
  if(!synthetic){
   if(source==='records')await savedCalls(root,page,alive)
   else await readCall(root,source,page,alive)
   return
  }
  const {version,cases}=await api('phone/check',{})
  if(!alive())return
  if(version!==1||!Array.isArray(cases)||!cases.length||cases.some(s=>!s.phone?.length))
   throw new Error('未返回完整场景，请核对工作台版本。')
  renderChecks(root,cases,part)
 }catch(error){
  if(alive())root.innerHTML=empty('暂时无法读取电话证据',error.message,
   '<button type="button" data-act="retry">重新读取</button>'+link(route+'/records','电话列表'))
 }
}
