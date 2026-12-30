import {app,$,actions,api,esc,go,fail,toast,button} from '../ui.js'

let context,input,node,permissionFor='',playingAt=0,serial=0,sequence=0,timer,task='',opened=false
let queue=[],levels=[[],[]]
const signal=(id,data)=>api('lab/jobs/'+id+'/signal',data)
export function canLeaveMonitor(path){
 if(!task||path==='#study/'+task)return true
 if(input||permissionFor===task)return window.confirm('离开将停止本页麦克风采集。确认离开吗？')
 return !opened||window.confirm('离开将停止本页监听，后台任务仍会继续。确认离开吗？')
}
export function leaveMonitor(path){
 if(task&&path!=='#study/'+task)detach()
}
export function detach(){
 serial++;clearTimeout(timer)
 node?.disconnect();input?.getTracks().forEach(track=>track.stop())
 context?.close().catch(()=>{})
 input=node=context=undefined;task='';permissionFor='';queue=[];sequence=0;playingAt=0;opened=false
}
window.addEventListener('pagehide',detach)
async function unlock(){
 if(!context)context=new AudioContext({sampleRate:16000})
 await context.resume()
}
// 点击确认时只准备播放上下文。排队期间不申请录音、也不缓存麦克风数据。
export async function prepareMicrophone(){
 detach()
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw new Error()
  await unlock()
  await context.audioWorklet.addModule(new URL('./recorder.js',import.meta.url))
 }catch{detach();throw new Error('请在支持麦克风的安全页面打开，任务尚未提交')}
}
export function bindMicrophone(id){permissionFor=id}
async function startCapture(identity,id){
 $('#liveStatus').textContent='后台已就绪，请允许使用麦克风'
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,channelCount:1},video:false})
  if(identity!==serial||permissionFor!==id){stream.getTracks().forEach(t=>t.stop());return}
  input=stream
  node=new AudioWorkletNode(context,'voice-recorder',{numberOfOutputs:0})
  node.port.onmessage=e=>{if(identity!==serial)return;queue.push(e.data);if(queue.length>8)queue.shift()}
  context.createMediaStreamSource(input).connect(node)
 }catch{
  await api('lab/jobs/'+id+'/stop',{}).catch(()=>{})
  if(identity===serial)$('#liveStatus').textContent='未获得麦克风权限，已请求停止'
  throw new Error('无法开启麦克风，请检查设备和浏览器授权')
 }
}
function play(pcm){
 if(!context||!pcm||context.state!=='running')return
 const data=new Int16Array(Uint8Array.from(atob(pcm),s=>s.charCodeAt(0)).buffer)
 const buf=context.createBuffer(1,data.length,16000)
 buf.copyToChannel(Float32Array.from(data,s=>s/32768),0)
 const output=context.createBufferSource()
 output.buffer=buf;output.connect(context.destination)
 playingAt=Math.max(context.currentTime+.018,playingAt)
 if(playingAt-context.currentTime<1){output.start(playingAt);playingAt+=buf.duration}
}
function chart(item){
 ;[item.input,item.output].forEach((v,i)=>{
  const canvas=$('#level'+i)
  if(!canvas)return
  const x=levels[i];x.push(Math.min(1,Math.sqrt(v/12000)))
  if(x.length>128)x.shift()
  const g=canvas.getContext('2d');g.clearRect(0,0,768,80);g.fillStyle=i?'#568ed6':'#299d80'
  x.forEach((n,j)=>g.fillRect(768-6*(x.length-j),39-n*38,4,Math.max(2,n*76)))
 })
}
export const monitorBox=kind=>`<section class="panel pad"><div class="spread">
 <h2 id="liveStatus">正在排队</h2><div class="buttons">
 ${kind==='DUPLEX'?button('listenLive','监听现场','ear')+button('intervene','调整客户意图'):''}
 ${kind==='JUDGE'?'':button('muteLive','静音 / 恢复')+button('finishLive','结束并保存','sets','primary')}
 ${button('stopLive','取消任务',null,'danger')}</div></div>
 ${kind==='JUDGE'?'<p>裁判独立处理所选原声，可离开页面。</p>':`<p>${kind==='MIC'?'麦克风模式需要保持本页面开启，离开将停止录音。':'双方分别维持独立会话。只有内置级联客户支持运行中更新意图。'}</p>
 <div class="waveform">${['客户','助手'].map((v,i)=>`<div class="soundLane"><b>${v}</b><canvas id="level${i}" width="768" height="80"></canvas></div>`).join('')}</div>
 <p id="events"></p>`}</section>`
export function attach(id,kind,rev){
 task=id;levels=[[],[]]
 const identity=serial
 let checked=0
 const tick=async()=>{
  if(serial!==identity||rev!==app.revision)return
  try{
   if(Date.now()-checked>800){
    const job=await api('lab/jobs/'+id)
    if(serial!==identity||rev!==app.revision)return
    if(!['QUEUED','RUNNING','STOPPING'].includes(job.status)){detach();go('study/'+id);return}
    checked=Date.now()
    if(job.status==='QUEUED'&&kind==='MIC')$('#liveStatus').textContent='正在排队，麦克风未启用'
    if(job.status==='RUNNING'&&!input)$('#liveStatus').textContent=kind==='JUDGE'?'正在评审':'等待会话就绪'
   }
   const sending=kind==='MIC'&&queue.length
   const data=sending?{action:'audio',seq:sequence,pcm:btoa(String.fromCharCode(...new Uint8Array(queue.shift())))}:{action:'monitor'}
   if(kind!=='JUDGE'){
    const r=await signal(id,data)
    if(serial!==identity||rev!==app.revision)return
    if(!r.waiting){
     if(kind==='MIC'&&!input&&permissionFor===id){
      await startCapture(identity,id)
      if(serial!==identity||rev!==app.revision)return
     }
     if(sending)sequence=r.seq
     $('#liveStatus').textContent=(r.muted?'已静音':'通话中')+' · '+(r.ms/1000).toFixed(1)+' 秒'
     $('#events').textContent=r.events.slice(-4).map(e=>e.ms+' ms '+e.text).join('　')
     chart(r);if(sending||opened)play(r.pcm)
    }
   }
   timer=setTimeout(tick,kind==='MIC'&&input?25:kind==='JUDGE'?750:180)
  }catch(e){if(identity===serial){detach();fail(e)}}
 }
 tick()
}
actions.listenLive=async()=>{
 const identity=serial
 await unlock()
 if(identity===serial&&task){opened=!opened;toast(opened?'开始监听':'停止监听')}
}
actions.intervene=async()=>{
 const text=window.prompt('调整客户下一轮意图。操作会记录在本次报告中。')
 if(text)await signal(task,{action:'prompt',text})
}
actions.finishLive=()=>signal(task,{action:'finish'})
actions.muteLive=()=>signal(task,{action:'mute'})
actions.stopLive=async()=>{if(window.confirm('取消本次任务？已发送的请求仍可能产生费用。'))await api('lab/jobs/'+task+'/stop',{})}
