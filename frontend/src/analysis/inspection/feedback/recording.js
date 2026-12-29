// 播放器绑定一通录音。切声道仅保留这通的位置，离开时废弃尚未完成的播放。
export function recording(audio,lane,run,fail,limit=Infinity){
 let end=null,revision=0,closed=false
 function load(){
  const target=run[lane.value]
  if(!/^[0-9a-f]{64}$/.test(target||''))return
  revision++;end=null
  const at=audio.currentTime||0
  audio.pause();audio.src='./api/audio/'+target
  if(at>0)audio.currentTime=at
 }
 lane.onchange=load;load()
 audio.ontimeupdate=()=>{
  if(audio.currentTime>=limit/1000||end!=null&&audio.currentTime>=end){
   audio.pause();end=null
  }
 }
 audio.onpause=()=>{if(audio.paused)end=null}
 function play(from,until){
  if(closed||!Number.isFinite(from)||from<0||until<=from)return
  const current=++revision
  end=Math.min(until,limit)/1000;audio.currentTime=from/1000
  audio.play().catch(error=>{
   if(!audio.isConnected||current!==revision)return
   // 用户暂停或切换期间，尚未开始出声的 play 会被浏览器取消。
   if(error.name==='AbortError'&&audio.paused&&!audio.error)return
   fail()
  })
 }
 return {play,around(at,start=0,stop=limit){
   if(Number.isFinite(at))play(Math.max(start,at-2000),Math.min(stop,at+2000))
  },stop(){
   closed=true;revision++;audio.pause()
   audio.onpause=audio.ontimeupdate=lane.onchange=null
   audio.removeAttribute('src');audio.load()
  }}
}
export function bindMarks(host,audio,form){
 host.querySelectorAll('[data-stamp]').forEach(el=>el.onclick=()=>{
  const field=form?.elements[el.dataset.stamp]
  if(!field||field.disabled)return
  field.value=Math.round(audio.currentTime*1000)
  field.dispatchEvent(new Event('input',{bubbles:true}))
  field.focus({preventScroll:true})
 })
}
