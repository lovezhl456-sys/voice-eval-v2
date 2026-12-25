import {app,$,esc,api,button,options,dialog,modal,busy,go,toast,player} from '../ui.js'
import {profileFields,profileValue} from '../quality/forms.js'
import {wav} from '../shared/sound.js'
import {splits,description,engineChoices,enqueue} from './jobs.js'

async function decode(file){
 if(!file?.size||file.size>128*1024*1024)throw new Error('请选择 128 MB 以内的音频')
 const audio=await new OfflineAudioContext(2,1,16000).decodeAudioData(await file.arrayBuffer()).catch(()=>null)
 if(!audio||audio.numberOfChannels>2||audio.duration<.02||audio.duration>480)throw new Error('请使用浏览器可解码的单声道或双声道录音，最长 8 分钟')
 return audio
}
function fileOf(x,i){return new File([wav(x.getChannelData(i))],'channel.wav',{type:'audio/wav'})}

function bindFiles(area){
 let current=[],urls=[]
 function release(){for(const url of urls)URL.revokeObjectURL(url);urls=[]}
 modal.addEventListener('close',release,{once:true})
 area.innerHTML=`<div class="labGrid">
 <label>文件布局<select name="layout">${options({mono:'单声道 · 只标客户',lr:'双声道 · 左客户，右对侧',rl:'双声道 · 右客户，左对侧',pair:'两个等长的单声道文件'},'mono')}</select></label>
 <label>录音名称<input required name="title" maxlength="160" placeholder="按文件名填写，可修改"></label>
 <label id="mainTrack"><span>客户录音</span><input type="file" accept="audio/*" name="voice" required></label>
 <label id="peerTrack" hidden>对侧录音<input type="file" accept="audio/*" name="other"></label>
 </div><p class="small">每份最长 8 分钟。按声道保留 16 kHz 试听轨。请确认两轨从同一时刻开始。</p>
 <div class="buttons">${button('checkTracks','试听分轨','ear')}</div><div id="trackPreview" class="labGrid"></div>`
 const form=area.closest('form'),fields=form.elements
 let seq=0
 function clear(){
  current=[];seq++;release();$('#trackPreview').replaceChildren()
  const layout=fields.layout.value
  $('#peerTrack').hidden=layout!=='pair';fields.other.required=layout==='pair'
  $('#mainTrack span').textContent=layout==='lr'||layout==='rl'?'双声道录音':'客户录音'
 }
 fields.layout.onchange=clear
 fields.voice.onchange=()=>{
  clear()
  if(fields.voice.files[0])fields.title.value=fields.voice.files[0].name.replace(/\.[^.]+$/,'').slice(0,160)
 }
 fields.other.onchange=clear
 async function prepare(){
  if(current.length)return current
  const ticket=++seq
  const layout=fields.layout.value
  const a=await decode(fields.voice.files[0])
  const stereo=layout==='lr'||layout==='rl'
  if(a.numberOfChannels!==(stereo?2:1))throw new Error('文件声道数与布局不同，请核对客户在哪一侧')
  const tracks=[fileOf(a,layout==='rl'?1:0)]
  if(stereo)tracks.push(fileOf(a,layout==='rl'?0:1))
  if(layout==='pair'){
   const b=await decode(fields.other.files[0])
   if(b.numberOfChannels!==1||a.length!==b.length)throw new Error('请提供两个同步等长的单声道文件')
   tracks.push(fileOf(b,0))
  }
  if(ticket!==seq||!area.isConnected||!fields.voice)throw new Error('文件选择已变，请重新核对')
  current=tracks
  urls=tracks.map(f=>URL.createObjectURL(f))
  $('#trackPreview').innerHTML=urls.map((u,i)=>`<label>${i?'对侧':'客户'} · ${a.duration.toFixed(2)} 秒<audio controls src="${u}"></audio></label>`).join('')
  return tracks
 }
 const check=area.querySelector('[data-act="checkTracks"]')
 check.onclick=()=>busy(check,prepare)
 return prepare
}

export function begin(available,route=''){
 const [run,turn,at]=String(route||'').split('~')
 dialog('新建标注批次',`<form id="labelCreation">
  <div class="labGrid">
   <label>录音来源<select name="kind">${options({sample:'用例库 · 自有录音',file:'新录音 · 单轨或同步双轨',call:'通话记录 · 自有或来电'},run?'call':app.samples.some(s=>s.source==='USER')?'sample':'file')}</select></label>
   ${engineChoices(available,true)}
  </div>
  <p class="small" id="sourceHint"></p>
  <section class="labelSource" id="sourceArea"></section>
  <div class="labGrid">
   <label>批次名称<input required name="name" maxlength="110" placeholder="例如 中文客服 · 打断复核"></label>
   <label>负责人<input required name="assignee" maxlength="60" placeholder="填写复核人或代号"></label>
   <label>录音语言<select name="lang">${options({zh:'中文',id:'印尼语',en:'英语',ja:'日语',ko:'韩语',yue:'粤语',vi:'越南语',th:'泰语',other:'其他语言代码'},'zh')}</select></label>
   <label>用途<select name="split">${options(splits,'evaluation')}</select></label>
  </div>
  <details class="qProfileBox"><summary>录音条件与同源分组（用于试算）</summary>${profileFields()}</details>
  <label id="customLanguage" hidden>语言代码<input name="code" maxlength="30" placeholder="例如 fr"></label>
  <label>来源与授权范围<input required name="rights" maxlength="250" placeholder="例如 自有测试录音，仅供本机评测"></label>
  <label class="inline" id="trainRight" hidden><input type="checkbox" name="allowed">已获训练授权，允许导出完整审核通过的片段。训练材料不能转评测用例。</label>
  <div class="buttons end"><button class="primary">创建并开始标注</button></div>
 </form>`,'listen')
 const form=$('#labelCreation'),f=form.elements,area=$('#sourceArea')
 let prepare=null
 const selected=new Set()
 const refresh=()=>{
  $('#sourceHint').textContent=description(f.engine.value)
  $('#trainRight').hidden=f.split.value!=='train'
  if(f.split.value!=='train')f.allowed.checked=false
  $('#customLanguage').hidden=f.lang.value!=='other';f.code.required=f.lang.value==='other'
 }
 function choose(){
  const type=f.kind.value
  f.split.disabled=type==='call'
  if(type==='call')f.split.value='evaluation'
  refresh();prepare=null;selected.clear()
  if(type==='file'){prepare=bindFiles(area);return}
  if(type==='sample'){
   const users=app.samples.filter(s=>s.source==='USER')
   area.innerHTML=`<div class="spread"><input type="search" aria-label="筛选自有录音" placeholder="搜索自有录音"><span id="sourcePicked"></span></div>
    <div class="labelPool"></div><p class="small">现有用例按输入段分别标注。要保留双轨，请选择新录音或通话记录。</p>`
   const input=area.querySelector('input')
   const amount=()=>$('#sourcePicked').textContent='已选 '+selected.size+' / 100'
   const draw=()=>{
    const items=users.filter(s=>s.title.toLowerCase().includes(input.value.trim().toLowerCase()))
    area.querySelector('.labelPool').innerHTML=items.map(s=>`<label class="inline">
      <input type="checkbox" value="${esc(s.id)}" ${selected.has(s.id)?'checked':''}>${esc(s.title)} <small>${s.spec.clips.length} 段</small></label>`).join('')||'<p>没有匹配的录音。可切换来源直接添加文件。</p>'
    amount()
   }
   input.oninput=draw
   area.querySelector('.labelPool').onchange=e=>{
    if(e.target.checked&&selected.size===100){e.target.checked=false;return}
    if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value)
    amount()
   }
   draw();return
  }
  area.innerHTML=`${run?'<p class="qCallout">带入原通话 · '+(at!=null?'复听位置 '+esc(at)+' ms':turn?'第 '+esc(turn)+' 轮':'优先定位已记录的异常事件')+'。须重新确认时序和动作。</p>':''}<div class="buttons"><input id="callSearch" placeholder="任务、用例或通话编号" value="${esc(run)}">${button('findSource','搜索通话')}</div>
   <label>最近 100 条匹配的完整通话<select name="run" required></select></label><div id="sourceAudio" class="labGrid"></div>`
  const select=f.run,btn=area.querySelector('button')
  const fetchCalls=async()=>{
   const items=await api('labels/calls?q='+encodeURIComponent($('#callSearch').value.trim()))
   if(!select.isConnected)return
   select.innerHTML=options({'':items.length?'选择一通':'没有符合条件的自有双轨通话',...Object.fromEntries(items.map(x=>[x.id,x.title]))},run)
   select.onchange=()=>{
    const r=items.find(i=>i.id===select.value)
    $('#sourceAudio').innerHTML=r?player(r.caller,'客户')+player(r.assistant,'助手'):''
   }
   select.onchange()
  }
  btn.onclick=()=>busy(btn,fetchCalls)
  busy(btn,fetchCalls)
 }
 f.kind.onchange=choose
 f.engine.onchange=f.lang.onchange=f.split.onchange=refresh
 choose()
 form.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   const kind=f.kind.value,mode=f.engine.value
   const settings={...profileValue(f),name:f.name.value,lang:f.lang.value==='other'?f.code.value:f.lang.value,assignee:f.assignee.value,
    split:f.split.value,rights:f.rights.value,allowed:f.allowed.checked,samples:[...selected]}
   if(kind==='sample'&&!selected.size)throw new Error('请先选择用例库中的录音')
   if(kind==='sample'&&mode!=='manual'){
    const count=app.samples.filter(s=>selected.has(s.id)).reduce((n,s)=>n+s.spec.clips.length,0)
    if(count>200)throw new Error('所选录音有 '+count+' 段输入，请分批预标，每次最多 200 段。')
   }
   let result
   if(kind==='file'){
    const files=await prepare()
    const data=new FormData()
    for(const k of ['name','lang','split','rights','assignee','allowed','quality','scene','speaker'])data.set(k,String(settings[k]))
    data.set('title',f.title.value);data.set('customer',files[0])
    if(files[1])data.set('peer',files[1])
    result=await api('labels/tracks',data)
   }else if(kind==='sample')result=await api('labels',settings)
   else result=await api('labels/calls',{settings,run:f.run.value,turn:run===f.run.value&&turn?+turn:null,atMs:run===f.run.value&&at!=null?+at:null})
   if(mode!=='manual'){
    try{await enqueue(result.ids.map(id=>({id,version:1})),mode)}
    catch(error){toast('录音已建档，预标未确认。'+error.message)}
   }
   if(form.isConnected){modal.close();go((result.ids.length>1?'labels/batch/':'labels/')+result.ids[0])}
  })
 }
}
