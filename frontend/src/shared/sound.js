import {esc,player} from '../ui.js'

// 本地解码已有媒体。上传统一使用 16 kHz PCM，播放与波形共用同一时间坐标。
export function wav(pcm,rate=16000){
 const buffer=new ArrayBuffer(44+pcm.length*2)
 const data=new DataView(buffer)
 const write=(at,text)=>[...text].forEach((s,i)=>data.setUint8(at+i,s.charCodeAt(0)))
 write(0,'RIFF');data.setUint32(4,36+pcm.length*2,true);write(8,'WAVEfmt ');data.setUint32(16,16,true)
 data.setUint16(20,1,true);data.setUint16(22,1,true);data.setUint32(24,rate,true)
 data.setUint32(28,rate*2,true);data.setUint16(32,2,true);data.setUint16(34,16,true)
 write(36,'data');data.setUint32(40,2*pcm.length,true)
 for(let i=0;i<pcm.length;i++)data.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,pcm[i]))*32767),true)
 return buffer
}
export async function pcmFile(file){
 if(!file?.size||file.size>32*1024*1024)throw new Error('请选择不超过 32 MB 的有效音频')
 const ctx=new OfflineAudioContext(1,1,16000)
 const media=await ctx.decodeAudioData(await file.arrayBuffer()).catch(()=>null)
 if(!media||media.duration>120)throw new Error('请选用浏览器能解码且不超过 120 秒的录音')
 const samples=new Float32Array(media.length)
 for(let i=0;i<media.numberOfChannels;i++){
  const part=media.getChannelData(i)
  for(let k=0;k<part.length;k++)samples[k]+=part[k]/media.numberOfChannels
 }
 return new File([wav(samples)],'clip.wav',{type:'audio/wav'})
}
export const waveform=(tracks)=>`<div class="waveform">
 ${tracks.filter(t=>t.id).map(t=>`<div class="soundLane" data-audio="${esc(t.id)}"><b>${esc(t.name)}</b><canvas width="1200" height="86" tabindex="0" aria-label="${esc(t.name)}波形，左右键定位"></canvas></div>`).join('')}
 <div class="playbar">${player(tracks.find(t=>t.id)?.id,'同步复听')}<select aria-label="播放音轨">${tracks.filter(t=>t.id).map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div>
 <span class="small">点击波形定位，切换音轨保留当前进度。</span></div>`
export async function loadWave(track,signal){
 const response=await fetch('./api/audio/'+encodeURIComponent(track),{signal})
 if(!response.ok)throw new Error('无法读取当前声道')
 const ctx=new OfflineAudioContext(1,1,16000)
 return ctx.decodeAudioData(await response.arrayBuffer())
}
export async function bindWave(root,load=loadWave){
 const audio=root.querySelector('.playbar audio')
 if(!audio)return
 const selector=root.querySelector('.playbar select')
 const lanes=Array.from(root.querySelectorAll('[data-audio]'))
 selector.onchange=()=>{
  const time=audio.currentTime,play=!audio.paused,rate=audio.playbackRate
  audio.src='./api/audio/'+selector.value
  audio.onloadedmetadata=()=>{audio.currentTime=Math.min(time,audio.duration);audio.playbackRate=rate;if(play&&audio.isConnected)audio.play().catch(()=>{})}
 }
 function seek(seconds){audio.currentTime=Math.max(0,seconds);audio.play().catch(()=>{})}
 audio.ontimeupdate=()=>lanes.forEach(l=>l.style.setProperty('--progress',Math.min(1,audio.currentTime/(audio.duration||1))))
 await Promise.all(lanes.map(async(l,index)=>{
  const c=l.querySelector('canvas'),g=c.getContext('2d')
  try{
   const buffer=await load(l.dataset.audio)
   if(!l.isConnected)return
   const x=buffer.getChannelData(0)
   g.fillStyle=['#5e89df','#279879','#dc9144'][index%3]
   for(let i=0;i<c.width;i+=2){
    let peak=0
    for(let j=Math.floor(i*x.length/c.width);j<Math.floor((i+2)*x.length/c.width);j++)peak=Math.max(peak,Math.abs(x[j]))
    const h=Math.max(1,Math.sqrt(peak)*42)
    g.fillRect(i,43-h,1.5,h*2)
   }
   c.onclick=e=>seek(e.offsetX/c.clientWidth*buffer.duration)
   c.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();seek(audio.currentTime+(e.key==='ArrowLeft'?-1:1))}}
  }catch{l.querySelector('b').textContent+=' · 无法绘制波形'}
 }))
}
