// 只记视图坐标和非敏感控件定位，表单内容由各业务草稿负责。
const candidates='input,textarea,select,button,a[href],audio,[tabindex]'
function identifier(el){
 return el.id||el.getAttribute('data-act')||el.getAttribute('data-focus')||el.getAttribute('aria-label')||el.name||el.getAttribute('href')||''
}
export function capture(root,view){
 if(root.inert)return
 view.y=window.scrollY
 const focused=document.activeElement
 if(root.contains(focused)&&focused!==root){
  const fields=Array.from(root.querySelectorAll(candidates))
  view.focus={key:identifier(focused),index:fields.indexOf(focused),from:focused.selectionStart,to:focused.selectionEnd}
 }
 view.scroll=[]
 const boxes=root.querySelectorAll('.table-wrap,.ix-table,.ix-case,[data-scroll],.stack,.traceList')
 boxes.forEach((el,i)=>{if(el.scrollTop||el.scrollLeft)view.scroll.push([i,el.scrollTop,el.scrollLeft])})
 view.open=Array.from(root.querySelectorAll('details')).map(d=>d.open)
 const audio=root.querySelector('.playbar audio')
 if(audio)view.sound={track:root.querySelector('.playbar select')?.value,time:audio.currentTime,rate:audio.playbackRate}
}
export function restore(root,view,keyboard){
 const audio=root.querySelector('.playbar audio')
 if(audio&&view.sound){
  const {track,time,rate}=view.sound,select=root.querySelector('.playbar select')
  if(track&&select&&Array.from(select.options).some(o=>o.value===track)){
   select.value=track
   audio.src='./api/audio/'+encodeURIComponent(track)
   audio.playbackRate=rate
   audio.currentTime=time
  }
 }
 const boxes=root.querySelectorAll('.table-wrap,.ix-table,.ix-case,[data-scroll],.stack,.traceList')
 root.querySelectorAll('details').forEach((el,i)=>{if(view.open?.[i]!=null)el.open=view.open[i]})
 for(const [i,y,x] of view.scroll||[])if(boxes[i]){boxes[i].scrollTop=y;boxes[i].scrollLeft=x}
 if(Number.isFinite(view.y))window.scrollTo(0,view.y)
 const focus=view.focus
 if(!keyboard&&focus?.key){
  const fields=Array.from(root.querySelectorAll(candidates))
  const el=fields[focus.index]&&identifier(fields[focus.index])===focus.key?fields[focus.index]:fields.find(x=>identifier(x)===focus.key)
  if(el&&!el.disabled){
   el.focus({preventScroll:true})
   if(focus.from!=null&&el.setSelectionRange)try{el.setSelectionRange(focus.from,focus.to)}catch{}
  }
 }
}
export function suspendAudio(){
 for(const audio of document.querySelectorAll('audio')){
  audio.pause()
  if(audio.getAttribute('src')?.startsWith('blob:'))URL.revokeObjectURL(audio.getAttribute('src'))
 }
}
