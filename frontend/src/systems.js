import {app,$,main,modal,actions,esc,title,link,button,empty,chip,modes,options,dialog,go,save,draft,api,busy,connectors,reset,icon,access,toast} from './ui.js'
import {resumeButton} from './shared/drafts.js'
import {includeTarget} from './shared/versions.js'
import {offerPlans} from './regression/join.js'
const descriptions={
 ECHO:'将检测到的一轮语音原样返回。可检查媒体路径、调度和打断，不评判回答内容。',
 STREAM:'通过 voice-eval/1 协议持续发送音频，接收增量声音、文字、打断和替答事件。',
 WAV:'向一个 HTTP 接口发送本轮 WAV，接收回答 WAV。适合单轮录音。',
 CASCADE:'由工作台控制话轮与打断，依次调用语音识别、文字模型和语音合成接口。',
 FISH:'通过本机实时网关发送连续语音，选择一个具体策略。',
 SIP:'向部署者允许的测试分机发起 SIP 呼叫，用双向 RTP 采集实际返听。'
}
export function systems(back){
 const items=app.targets
 main.innerHTML=title('语音系统','每个配置保存为独立版本。停用后仍可以查看历史记录。',
 resumeButton(back)+(draft.samples.length&&!back?link('new','返回已选 '+draft.samples.length+' 题','back'):'')+button('addTarget','接入语音系统','add','primary'))+
 '<p class="railNote">本机回声只检查链路。评测回答可接入内置级联或支持文字事件的实时系统。外部地址和凭据由部署者配置，页面只填写变量名。</p>'+
 (items.length?'<div class="grid">'+items.map(t=>'<section class="panel pad target"><div class="spread"><h2>'+esc(t.name)+' <small>'+esc(t.revision)+'</small></h2>'+chip(t.enabled?'已启用':'停用',t.enabled?'green':'')+'</div><h3>'+connectors[t.kind]+'</h3><p>'+descriptions[t.kind]+'</p><div class="tags">'+t.modes.map(m=>chip(modes[m])).join('')+'</div><div class="buttons">'+
 (t.enabled?button('choose:'+t.id,'用此版本评测','play'):'')+(app.admin?button('addTarget:'+t.id,'复制为新版本',null,'text')+button('toggle:'+t.id,t.enabled?'停用':'启用',null,'text'):'')+'</div></section>').join('')+'</div>':
 '<section class="panel pad"><h2>从已有系统开始</h2><p>先接入一个版本即可保存基线。没有语音服务时，可先用本机回声检查录音和电话链路。</p><div class="stack">'+Object.entries(connectors).map(([k,l])=>
 '<div class="row"><div><h3>'+l+'</h3><p>'+descriptions[k]+'</p></div>'+button('addTarget:'+k,'配置','arrow')+'</div>').join('')+'</div></section>')
}
export function phone(){
 const p=app.phone
 main.innerHTML=title('电话接入','按任务开启 SIP 监听。未提交接听任务时，工作台不会自动接听来电。',link('replay','离线弱网复演','wave'))+
 '<div class="grid"><section class="panel pad"><span class="emblem">'+icon('repeat',22)+'</span><h2>用固定录音拨测</h2><p>将录音作为来电方，通过真实的 SIP 信令和双向 RTP 检查接通、首声与停声。可选本机回环或已登记的测试分机。</p>'+button('phoneTest','选择录音拨测','arrow','primary')+'</section>'+
 '<section class="panel pad"><span class="emblem">'+icon('phone',22)+'</span><h2>接听一次电话</h2><p>选择要接听的语音系统。任务执行后 60 秒内拨入指定分机，最长通话 180 秒。自然来电单独归档。</p>'+button('incoming','新建接听任务','phone','primary')+'</section></div>'+
 '<section class="panel pad"><h2>监听设置</h2><div class="stats"><div>测试分机<strong>'+esc(p.extension)+'</strong></div><div>SIP / UDP<strong>'+p.port+'</strong></div><div>RTP 起始端口<strong>'+p.rtp+'</strong></div><div>采样率<strong>8 kHz</strong></div></div>'+
 '<p>接听地址 <code>sip:'+esc(p.extension)+'@'+esc(p.address)+':'+p.port+'</code> · G.711 PCMU / PCMA · 20 毫秒</p><p>只允许配置中指定的对端。'+(p.dial?'已指定可呼叫的测试分机。':'未配置外部分机，录音拨测默认在本机回环。')+'</p></section>'
}
actions.phoneTest=()=>{draft.mode='PHONE';draft.basis='';delete draft.selection;save();go('new')}
actions.incoming=()=>{reset({mode:'INBOUND',title:'电话接听'});go('new')}
actions.choose=id=>includeTarget(app.targets.find(t=>t.id===id))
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
 const cfg=t?.config||{}
 const kind=t?.kind||((key in connectors)?key:'ECHO')
 dialog(t?'复制为新版本':'接入语音系统','<form id="connect"><label>接入方式<select name="kind">'+options(connectors,kind)+'</select></label><p class="hint" id="desc"></p><div class="grid">'+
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
  $('#fields').innerHTML=(k==='CASCADE'?url('asr','识别地址 · WAV → JSON text','http://127.0.0.1:9010/asr')+url('answer','回答地址 · messages → text 或 choices','http://127.0.0.1:9011/v1/chat/completions')+
   url('tts','合成地址 · JSON text / voice → WAV','http://127.0.0.1:9012/tts')+
   '<div class="grid">'+input('文字模型标识','model',cfg.model||'')+input('音色标识','voice',cfg.voice||'')+'</div>'+
   '<label class="inline"><input type="checkbox" name="semantic" '+(cfg.semantic?'checked':'')+'>语义判停、短附和复核与弱音插话</label>'+
   '<label class="inline"><input type="checkbox" name="prefetch" '+(cfg.prefetch?'checked':'')+'>提前请求并合成首句（需启用语义判停，可能增加上游用量）</label>':
   k==='STREAM'?input('本机流式地址','answer',cfg.answer||'tcp://127.0.0.1:9511','required type="url"')+
    '<label>协议角色<select name="model">'+options({native:'实时语音模型（native）',agent:'已有语音系统（agent）'},cfg.model)+'</select></label><p class="small">版本须与适配器回复的 version 一致。</p>':
   k==='WAV'?url('answer','接收音频的接口 · POST audio/wav → audio/wav','http://127.0.0.1:9010/reply'):
   k==='FISH'?input('本机网关地址','answer',cfg.answer||'http://127.0.0.1:8795','required type="url"')+
    '<label>策略<select name="model">'+options({fish:'Fish 提前起草',fish_end:'Fish 话轮结束生成',native:'AmphionLive 独立',amphion:'ATD 并行',gated:'ATD 首声门控',gated_yield:'ATD 门控与让话'},cfg.model)+'</select></label>':
   k==='SIP'&&!app.phone.dial?'<p class="warn">请先由部署者设置 VOICE_SIP_DIAL。只测本机回环时，选择上面的本机回声或内置级联。</p>':'')+
   (net&&k!=='FISH'?input('回答接口凭据的环境变量名（选填）','keyRef',cfg.keyRef||'','placeholder="VOICE_KEY_MODEL，没有凭据可留空"')+'<p class="small">只填变量名。地址限本机 127.0.0.1 或管理员允许的 HTTPS 服务。</p>':'')+
   (k!=='ECHO'?input('单通最高预留（美元）','reserve',cfg.reserve??0,'required type="number" min="0" max="1000" step="0.000001"')+'<p class="small">确认无费用时填 0。外部 HTTPS 需预留费用。平台按预留金额控制提交，实际结算由服务商处理。</p>':'')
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
