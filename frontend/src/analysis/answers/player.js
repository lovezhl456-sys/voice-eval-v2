import {esc,exampleAudio,icon} from '../../ui.js'
import {listenOnly} from './data.js'
import {alignedPoint} from './queue.js'
import {continuation,reviewEnd} from '../continuation.js'

const seconds=n=>(n/1000).toFixed(2)+' 秒'
export const deck=`<div class="ansDeck" hidden>
 <div class="ansTimes"></div><p class="ansAlign small" role="status" hidden></p>
 <div class="ansTransport">
  <select aria-label="回答复听声道"><option value="mixed">双方合听</option><option value="caller">客户原声</option><option value="assistant">助手实播</option></select>
  <audio aria-label="回答复听" controls preload="metadata"></audio>
  <div class="buttons"><button type="button" data-at="intro">听问题</button><button type="button" data-at="pause" hidden title="从停顿前半秒开始合听双方">听停顿</button>
  <button type="button" data-at="tail" hidden title="从标注句末前半秒开始听客户原声">听句末</button>
  <button type="button" data-at="reply">${icon('play',14)}听回答</button><button type="button" data-at="gap" hidden title="从助手最长内部空白前半秒开始播放">听中途空白</button><button type="button" data-at="end">听末尾</button></div>
 </div><p role="status" class="ansAudioError small" hidden></p></div>`

function lane(label,signal,total){
 const span=signal?.firstMs==null?'':`<i style="left:${100*signal.firstMs/total}%;width:${100*(signal.lastMs-signal.firstMs)/total}%"></i>`
 return `<div><span>${esc(label)}</span><b>${span}</b><span>${span?seconds(signal.firstMs)+' – '+seconds(signal.lastMs):'未检出持续声'}</span></div>`
}

// 进度刷新不重建音频控件。切换录音时中止上一次读取并释放对象地址。
export function player(root,archive,locate=false){
 const audio=root.querySelector('audio'),mode=root.querySelector('select'),notice=root.querySelector('.ansAudioError')
 const positions=new Map()
 const status=root.querySelector('.ansAlign')
 let rate=1,wanted=0
 const point=()=>({lane:mode.value,ms:audio.readyState?Math.round(audio.currentTime*1000):wanted,rate})
 audio.addEventListener('ratechange',()=>{if(audio.readyState&&audio.hasAttribute('src'))rate=audio.playbackRate})
 let item=null,pending=null,blob='',serial=0,laneKey=''
 function stop(){
  serial++;pending?.abort();pending=null
  audio.pause();audio.onloadedmetadata=null;audio.onerror=null
  audio.removeAttribute('src');audio.load()
  if(blob)URL.revokeObjectURL(blob)
  blob='';laneKey=''
 }
 function error(message){notice.textContent=message;notice.hidden=false}
 async function load(key,ms,play){
  if(!item||root.hidden)return
  const take=item.take,hash=take[key]
  if(!hash){error('当前声道没有录音');return}
  mode.value=key
  notice.hidden=true
  wanted=ms
  if(key!==laneKey||!audio.hasAttribute('src')){
   stop()
   const ticket=serial
   try{
    if(archive){
     pending=new AbortController()
     const audioData=await exampleAudio(hash,pending.signal)
     if(ticket!==serial)return
     blob=URL.createObjectURL(audioData)
    }
    laneKey=key
    audio.onerror=()=>{if(ticket===serial){laneKey='';error('无法读取这条声音，请核对录音或切换声道重试')}}
    audio.defaultPlaybackRate=rate
   audio.src=blob||'./api/audio/'+encodeURIComponent(hash)
   }catch(err){if(ticket===serial)error(err.message);return}
  }
  const request=serial
  const position=()=>{
   if(request!==serial)return
   audio.currentTime=Math.max(0,Math.min(ms/1000,audio.duration||Infinity))
   audio.playbackRate=rate
   if(play)audio.play().catch(e=>{if(request===serial&&e.name!=='AbortError')error('请用播放器的播放键开始复听')})
  }
  if(audio.readyState)position()
  else audio.onloadedmetadata=position
 }
 function jump(key){
  if(!item)return
  const s=item.scan
  if(key==='cue'){
   const at=item.human?.checklist?.cueMs
   if(locate&&Number.isFinite(at)&&at>=0&&at<s.durationMs)
    return load(item.take.mixed?'mixed':'assistant',Math.max(0,at-500),true)
   return
  }
  if(key==='gap'){
   if(locate&&s.assistant?.gapAtMs!=null)return load('assistant',Math.max(0,s.assistant.gapAtMs-500),true)
   return
  }
  if(key==='tail'){
   const at=reviewEnd(item.take.result)
   if(locate&&item.take.caller&&at!=null)return load('caller',Math.max(0,at-500),true)
   return
  }
  if(key==='pause'){
   const cue=locate&&item.take.mixed&&continuation(item.take.result)
   if(cue)return load('mixed',Math.max(0,cue.start-500),true)
   return
  }
  if(listenOnly(item,archive)){
   if(key==='end')return load('mixed',Math.max(0,s.durationMs-2800),true)
   return load(key==='intro'?'caller':'mixed',0,true)
  }
  if(key==='intro')return load('caller',Math.max(0,(s.customer?.firstMs||0)-240),true)
  if(key==='end')return load('assistant',Math.max(0,s.durationMs-2800),true)
  return load('assistant',Math.max(0,(s.assistant?.firstMs??s.clipMs)-300),true)
 }
 mode.onchange=()=>load(mode.value,audio.currentTime*1000,!audio.paused)
 for(const b of root.querySelectorAll('[data-at]'))b.onclick=()=>jump(b.dataset.at)
 function show(v,play=false,saved=null){
  if(v===item){if(play)jump('reply');return}
  const last=item,previous=last&&!root.hidden?point():null
  if(previous)positions.set(last.id,previous)
  const swap=locate&&previous&&v&&last.pair===v.pair
  const aligned=swap?alignedPoint(last,v,previous.ms):null
  const restore=locate&&v?(saved?.id===v.id?saved:positions.get(v.id)):null
  stop();item=v;wanted=0
  status.hidden=!locate||!v||v.pair.versions.length<2
  if(!status.hidden){
   const other=v.pair.versions.find(w=>w!==v)
   const match=swap?aligned!=null:alignedPoint(v,other,0)!=null
   status.textContent=match?'同一标注选区 · 换版按相对句末对齐':'仅能分别复听 · 无共同听点，各自保留位置'
  }
  const s=v?.scan
  const original=listenOnly(v,archive)
  root.hidden=!s?.evidence&&!original
  if(root.hidden)return
  root.querySelector('.ansTimes').innerHTML=original?
   '<p class="small">这道题不要求回答，可切换声道复听原通话。助手可能在继续播放之前的内容。</p>':
   lane('客户',s.customer,s.durationMs)+lane('助手 '+v.side,s.assistant,s.durationMs)
  root.querySelector('[data-at=reply]').hidden=original
  root.querySelector('[data-at=pause]').hidden=!(locate&&v.take.mixed&&continuation(v.take.result))
  root.querySelector('[data-at=tail]').hidden=!(locate&&v.take.caller&&reviewEnd(v.take.result)!=null)
  const gap=root.querySelector('[data-at=gap]')
  gap.hidden=!(locate&&s.assistant?.gapAtMs!=null&&s.assistant.maxGapMs>=1000)
  if(!gap.hidden)gap.textContent='听中途空白 '+seconds(s.assistant.maxGapMs)
  root.querySelector('[data-at=intro]').textContent=original?'听客户':'听问题'
  mode.querySelector('[value="mixed"]').disabled=!v.take.mixed
  if(saved?.id===v.id&&saved.rate>=0.25&&saved.rate<=4)rate=saved.rate
  if(aligned!=null)load(v.take[previous.lane]?previous.lane:v.take.mixed?'mixed':'caller',aligned,play)
  else if(restore&&['mixed','caller','assistant'].includes(restore.lane)&&v.take[restore.lane]&&
      Number.isFinite(restore.ms)&&restore.ms>=0&&restore.ms<s.durationMs)load(restore.lane,restore.ms,play)
  else if(play)jump('reply')
  else load(v.take.mixed?'mixed':'caller',0,false)
 }
 return {stop,show,jump,position:point,seek:at=>load(item?.take.mixed?'mixed':'assistant',Math.max(0,at-300),true),playing:()=>!audio.paused,toggle(){
  if(!audio.paused)audio.pause()
  else if(audio.hasAttribute('src'))audio.play().catch(()=>error('声音尚未就绪，请重试'))
  else jump('reply')
 }}
}
