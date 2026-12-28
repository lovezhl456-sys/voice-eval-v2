import {loadDraft,confirmReplacement} from './planning/handoff.js'
import {app,$,main,modal,actions,esc,title,link,button,empty,chip,modes,options,dialog,go,save,draft,api,busy,connectors,icon,access,toast} from './ui.js'
import {resumeButton} from './shared/drafts.js'
import {includeTarget} from './shared/versions.js'
import {offerPlans} from './regression/join.js'
import {localButton,localOnly,localHint} from './shared/local-asr.js'
import {voiceRoutes,systemActions} from './shared/voice-routes.js'
const descriptions={
 LOCAL_ASR:'离线读取已核对的客户选区，只评识别终稿。版本绑定本机处理器和权重，运行时不拨号或合成回复。',
 ECHO:'将检测到的一轮语音原样返回。可检查媒体路径、调度和打断，不评判回答内容。',
 STREAM:'通过 voice-eval/1 协议持续发送音频，接收增量声音、文字、打断和替答事件。',
 WAV:'向一个 HTTP 接口发送本轮 WAV，接收回答 WAV。适合单轮录音。',
 CASCADE:'由工作台控制话轮与打断，依次调用语音识别、文字模型和语音合成接口。',
 FISH:'通过本机实时网关发送连续语音，选择一个具体策略。',
 SIP:'向部署者允许的测试分机发起 SIP 呼叫，用双向 RTP 采集实际返听。'
}
// 只把预设送给本工作台的后端。历史被测系统复制时沿用原地址和参数。
function bindCascade(form,original){
 const base='http://127.0.0.1:8790/v1'
 const preset={asr:base+'/audio/transcriptions',answer:base+'/chat/completions',tts:base+'/audio/speech',model:'eval.answer',keyRef:''}
 const toggle=$('#localCascade')
 const fields=Object.keys(preset)
 const previous={}
 toggle.checked=!original||original.config.answer===preset.answer
 function select(){
  for(const name of fields){
   const field=form.elements[name]
   if(toggle.checked)previous[name]=field.value
   field.value=toggle.checked?preset[name]:previous[name]??field.value
   field.readOnly=toggle.checked
  }
  form.elements.voice.required=toggle.checked
  const fee=form.elements.reserve
  if(toggle.checked&&Number(fee.value)===0)fee.value='0.05'
  fee.min=toggle.checked?'0.000001':'0'
  form.elements.keyRef.closest('label').hidden=toggle.checked
  form.elements.keyRef.closest('label').nextElementSibling.hidden=toggle.checked
  $('#gatewayNote').hidden=!toggle.checked
 }
 toggle.onchange=select
 select()
}
const general=Object.fromEntries(Object.entries(connectors).filter(([k])=>k!=='LOCAL_ASR'))
export function systems(back){
 const items=app.targets,routes=voiceRoutes(items)
 const resume=resumeButton(back)+(draft.samples.length&&!back?link('new','返回已选 '+draft.samples.length+' 题','back'):'')
 if(routes){
  main.innerHTML=title('语音系统','选择主测或对照版本开始评测。已有任务保留当时的版本记录。',
   resume+(app.admin?link(back?'models/'+back:'models','模型中心','gear'):''))+systemActions(routes,app.admin)
  return
 }
 main.innerHTML=title('语音系统','每个配置保存为独立版本。停用后仍可以查看历史记录。',
 resume+localButton()+button('addTarget','接入语音系统','add','primary'))+
 '<p class="railNote">本机回声只检查链路。评测回答可接入内置级联或支持文字事件的实时系统。外部地址和凭据由部署者配置，页面只填写变量名。</p>'+
 (items.length?'<div class="grid">'+items.map(t=>'<section class="panel pad target"><div class="spread"><h2>'+esc(t.name)+' <small>'+esc(t.revision)+'</small></h2>'+chip(t.enabled?'已启用':'停用',t.enabled?'green':'')+'</div><h3>'+connectors[t.kind]+'</h3><p>'+descriptions[t.kind]+'</p><div class="tags">'+(localOnly(t)?chip('仅识别题'):t.modes.map(m=>chip(modes[m])).join(''))+'</div><div class="buttons">'+
 (t.enabled?button('choose:'+t.id,'用此版本评测','play'):'')+(app.admin?(localOnly(t)?'':button('addTarget:'+t.id,'复制为新版本',null,'text'))+button('toggle:'+t.id,t.enabled?'停用':'启用',null,'text'):'')+'</div></section>').join('')+'</div>':
 '<section class="panel pad"><h2>从已有系统开始</h2><p>先接入一个版本即可保存基线。没有语音服务时，可先用本机回声检查录音和电话链路。</p><div class="stack">'+Object.entries(general).map(([k,l])=>
 '<div class="row"><div><h3>'+l+'</h3><p>'+descriptions[k]+'</p></div>'+button('addTarget:'+k,'配置','arrow')+'</div>').join('')+'</div></section>')
}
export function phone(){
 const p=app.phone
 main.innerHTML=title('电话接入','按任务开启 SIP 监听。未提交接听任务时，工作台不会自动接听来电。',(app.admin?link('validation/phone','电话验证','check'):'')+link('replay','离线弱网复演','wave'))+
 '<div class="grid"><section class="panel pad"><span class="emblem">'+icon('repeat',22)+'</span><h2>用固定录音拨测</h2><p>将录音作为来电方，通过真实的 SIP 信令和双向 RTP 检查接通、首声与停声。可选本机回环或已登记的测试分机。</p>'+button('phoneTest','选择录音拨测','arrow','primary')+'</section>'+
 '<section class="panel pad"><span class="emblem">'+icon('phone',22)+'</span><h2>接听一次电话</h2><p>选择要接听的语音系统。任务执行后 60 秒内拨入指定分机，最长通话 180 秒。自然来电单独归档。</p>'+button('incoming','新建接听任务','phone','primary')+'</section></div>'+
 '<section class="panel pad"><h2>监听设置</h2><div class="stats"><div>测试分机<strong>'+esc(p.extension)+'</strong></div><div>SIP / UDP<strong>'+p.port+'</strong></div><div>RTP 起始端口<strong>'+p.rtp+'</strong></div><div>采样率<strong>8 kHz</strong></div></div>'+
 '<p>接听地址 <code>sip:'+esc(p.extension)+'@'+esc(p.address)+':'+p.port+'</code> · G.711 PCMU / PCMA · 20 毫秒</p><p>只允许配置中指定的对端。'+(p.dial?'已指定可呼叫的测试分机。':'未配置外部分机，录音拨测默认在本机回环。')+'</p></section>'
}
actions.phoneTest=()=>{
 if(draft.basis||draft.selection||draft.mode==='INBOUND'){
  if(!confirmReplacement('用原题另建电话回放评测，重新选择版本和预检？'))return
  loadDraft({mode:'PHONE',samples:draft.samples},'电话回放')
 }else{draft.mode='PHONE';save()}
 go('new')
}
actions.incoming=()=>{
 if(draft.mode!=='INBOUND'){
  if(!confirmReplacement('新建接听任务，改为接听下一通电话？'))return
  loadDraft({mode:'INBOUND',title:'电话接听'},'电话接入')
 }
 go('new')
}
actions.choose=id=>includeTarget(app.targets.find(t=>t.id===id))
actions.localAsr=async()=>{
 if(!app.admin){actions.unlock();return}
 dialog('本机识别器',`<div id="localProfiles"><p class="hint">${localHint}</p>
  <p role="status">正在核对本机处理器与权重版本，首次读取可能需要几秒钟。</p>
  <div class="stack"></div></div>`)
 const box=$('#localProfiles'),status=box.querySelector('[role=status]'),list=box.querySelector('.stack')
 let profiles
 try{profiles=await api('targets/local-asr')}
 catch(e){if(box.isConnected)status.textContent=e.message;return}
 if(!box.isConnected||!modal.open)return
 const adding=$('#regEditor')||location.hash==='#new'
 status.textContent='本机可用 '+profiles.length+' 个版本。登记时固定版本，已有版本可直接选用。当前没有发送录音。'
 for(const p of profiles){
  const existing=app.targets.find(t=>localOnly(t)&&t.config?.asr===p.digest&&t.config.model===p.model)
  const row=document.createElement('div')
  row.className='row localProfile';row.dataset.model=p.model
  const name=existing?existing.enabled?(adding?'选用':'已登记'):'已停用':adding?'登记并选用':'登记版本'
  const method=p.model==='senseSplit'?'按长静音分段 · 自动识别语种':p.model==='sense'?'整段 · 自动识别语种':'整段 · 使用标注语种'
  row.innerHTML=`<div><b>${esc(p.name)}</b><p class="small">${esc(p.revision)} · ${method}</p></div><button type="button">${name}</button>`
  const btn=row.querySelector('button')
  btn.disabled=!!existing&&(!existing.enabled||!adding)
  if(existing&&!existing.enabled)row.querySelector('div').insertAdjacentHTML('beforeend',link('targets','到语音系统启用','gear','text'))
  btn.onclick=()=>busy(btn,async()=>{
   list.inert=true
   try{
    const target=existing||await api('targets/local-asr',{model:p.model,digest:p.digest})
    if(!box.isConnected||!modal.open)return
    if($('#regEditor')){
     modal.close()
     $('#regEditor').dispatchEvent(new CustomEvent('regTarget',{detail:target}))
    }else if(location.hash==='#new')includeTarget(target)
    else if(location.hash.startsWith('#targets'))await offerPlans(target)
    else {modal.close();go('targets')}
   }finally{list.inert=false}
  })
  list.append(row)
 }
 if(profiles.some(p=>p.model==='senseSplit')){
  const note=document.createElement('p')
  note.className='small'
  note.textContent='分段版只跳过至少 1.2 秒的全零静音，保留发言前后各 240 毫秒。带底噪的录音可能仍整段识别。'
  box.append(note)
 }
}
actions.toggle=async id=>{
 const t=app.targets.find(t=>t.id===id)
 await api('targets/'+id+'/state',{enabled:!t.enabled});go(location.hash.slice(1)||'targets')
}
actions.unlock=()=>{
 if(app.admin){access('');go(location.hash.slice(1)||'home');return}
 dialog('管理授权','<form id="admin"><p>填写部署时设定的管理令牌。授权仅在当前页面有效。</p><label>管理令牌<input type="password" autocomplete="off" required autofocus name="token"></label><div class="buttons end"><button class="primary">验证</button></div></form>')
 $('#admin').onsubmit=e=>{
  e.preventDefault();const token=e.currentTarget.elements.token.value
  busy(e.submitter,async()=>{
   access(token)
   if(!(await api('bootstrap')).admin){access('');throw new Error('授权失败，请检查当前实例的令牌')}
   modal.close();go(location.hash.slice(1)||'home')
  })
 }
}
const input=(label,name,value,attrs='')=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>'
const number=(label,name,value,min,max)=>input(label,name,value,'type="number" min="'+min+'" max="'+max+'" required')
actions.addTarget=key=>{
 if(!app.admin){actions.unlock();return}
 const t=app.targets.find(v=>v.id===key)
 if(localOnly(t)||key==='LOCAL_ASR')return actions.localAsr()
 const cfg=t?.config||{}
 const kind=t?.kind||((key in connectors)?key:'ECHO')
 dialog(t?'复制为新版本':'接入语音系统','<form id="connect"><label>接入方式<select name="kind">'+options(t?.voiceRoute?{STREAM:connectors.STREAM}:general,kind)+'</select></label><p class="hint" id="desc"></p><div class="grid">'+
 input('系统名称','name',t?.name||'','autofocus required maxlength="90" placeholder="例如 售后助手"')+
 input('版本','revision',t?'':'v1','required maxlength="48" placeholder="例如 v2"')+'</div><div id="fields"></div>'+
 '<details><summary>话轮与媒体参数</summary><div class="grid">'+number('句末静音（ms）','silenceMs',cfg.silenceMs??360,120,3000)+number('插话确认（ms）','interruptMs',cfg.interruptMs??100,40,1200)+number('语音能量阈值','threshold',cfg.threshold??180,20,5000)+number('额外播放延时（ms）','latencyMs',cfg.latencyMs??0,0,6000)+'</div><p class="small">句末与打断参数用于本机回声及内置级联。整段接口每段只调用一次，流式系统和分机由对端决定何时开口。</p></details>'+
 '<div class="buttons end"><button class="primary">保存版本</button></div></form>','wide')
 const f=$('#connect')
 function fields(){
  const k=f.elements.kind.value
  $('#desc').textContent=descriptions[k]
  const net=['WAV','FISH','CASCADE'].includes(k)
  const url=(n,l,h)=>input(l,n,cfg[n]||'','type="url" required placeholder="'+h+'"')
  $('#fields').innerHTML=(k==='CASCADE'?'<label class="inline"><input type="checkbox" id="localCascade">使用模型网关 · 本机语音 + GPT 回答</label>'+
   '<p class="small" id="gatewayNote">识别 eval.asr 和合成 eval.tts 在本机。eval.answer 将转写、上下文和指令发给 OpenAI 的 GPT-5.4 mini。按用量计费，和 9989 电话共用每日 50 美元。请先启动语音服务并填写音色。取消勾选可登记独立被测系统。</p>'+url('asr','识别地址 · WAV → JSON text','http://127.0.0.1:9010/asr')+url('answer','回答地址 · messages → text 或 choices','http://127.0.0.1:9011/v1/chat/completions')+
   url('tts','合成地址 · JSON text / voice → WAV','http://127.0.0.1:9012/tts')+
   '<div class="grid">'+input('文字模型标识','model',cfg.model||'')+input('音色标识','voice',cfg.voice||'')+'</div>'+
   '<label class="inline"><input type="checkbox" name="semantic" '+(cfg.semantic?'checked':'')+'>语义判停、短附和复核与弱音插话</label>'+
   '<label class="inline"><input type="checkbox" name="prefetch" '+(cfg.prefetch?'checked':'')+'>提前请求并合成首句（需启用语义判停，可能增加上游用量）</label>':
   k==='STREAM'?input('本机流式地址','answer',cfg.answer||'tcp://127.0.0.1:9511','required type="url"')+
    '<label>协议角色<select name="model">'+options({native:'实时语音模型（native）',agent:'已有语音系统（agent）'},cfg.model)+'</select></label><p class="small">版本须与适配器回复的 version 一致。</p>':
   k==='WAV'?url('answer','接收音频的接口 · POST audio/wav → audio/wav','http://127.0.0.1:9010/reply'):
   k==='FISH'?input('本机网关地址','answer',cfg.answer||'http://127.0.0.1:8795','required type="url"')+
    '<label>策略<select name="model" aria-describedby="resumeHint">'+options({fish:'Fish 提前起草',fish_end:'Fish 话轮结束生成',native:'AmphionLive 独立',amphion:'ATD 并行',gated:'ATD 首声门控',gated_yield:'ATD 门控与让话',gated_resume:'ATD 续说保护与让话',gated_focus:'ATD 续说与整句复核'},cfg.model)+'</select></label>'+
    '<p class="small" id="resumeHint" aria-live="polite" hidden></p>':
   k==='SIP'&&!app.phone.dial?'<p class="warn">请先由部署者设置 VOICE_SIP_DIAL。只测本机回环时，选择上面的本机回声或内置级联。</p>':'')+
   (net&&k!=='FISH'?input('回答接口凭据的环境变量名（选填）','keyRef',cfg.keyRef||'','placeholder="VOICE_KEY_MODEL，没有凭据可留空"')+'<p class="small">只填变量名。地址限本机 127.0.0.1 或管理员允许的 HTTPS 服务。</p>':'')+
   (k!=='ECHO'?input('单通最高预留（美元）','reserve',cfg.reserve??0,'required type="number" min="0" max="1000" step="0.000001"')+'<p class="small">确认无费用时填 0。外部 HTTPS 需预留费用。平台按预留金额控制提交，实际结算由服务商处理。</p>':'')
  if(t?.voiceRoute){
   // 从双路线复制时保留当前适配器，避免新版本保存后被分到其他路线。
   for(const name of ['answer','reserve'])f.elements[name].readOnly=true
   f.elements.model.replaceChildren(new Option('智能体','agent',true,true))
  }
  if(k==='CASCADE')bindCascade(f,t?.kind==='CASCADE'?t:null)
  if(k==='FISH'){
   const model=f.elements.model,hint=$('#resumeHint')
   const hints={
    gated_resume:'中文自由问答中，句子未说完时继续听，首包发出前再检查续说。需支持 resume_v2 的本机网关。原版对照可选「ATD 门控与让话」。',
    gated_focus:'仅增强中文自由问答。留空任务指令，系统会用本轮完整问句复核回答对象和补充条件。填写指令后及其他场景沿用原策略。需本机网关支持 resume_v2 和 focus_v1。可与「ATD 续说保护与让话」对照。'
   }
   model.onchange=()=>{hint.textContent=hints[model.value]||'';hint.hidden=!hint.textContent}
   model.onchange()
  }
 }
 fields();f.elements.kind.onchange=fields
 f.onsubmit=e=>{
  e.preventDefault()
  const {kind,name,revision,...config}=Object.fromEntries(new FormData(f))
  config.semantic=!!config.semantic;config.prefetch=!!config.prefetch
  if(config.prefetch&&!config.semantic){toast('提前合成需先启用语义判停');return}
  for(const n of ['silenceMs','interruptMs','threshold','latencyMs','reserve'])config[n]=Number(config[n]||0)
  busy(e.submitter,async()=>{
   const target=await api('targets',{name,revision,kind,config})
   if(!f.isConnected)return
   if($('#regEditor')){
    modal.close()
    $('#regEditor').dispatchEvent(new CustomEvent('regTarget',{detail:target}))
   }else if(location.hash==='#new')includeTarget(target)
   else if(location.hash.startsWith('#targets')){await offerPlans(target);return}
   else {modal.close();go(location.hash.slice(1)||'targets')}
   toast('版本已保存')
  })
 }
}
