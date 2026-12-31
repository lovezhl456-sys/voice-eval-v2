// 只记视图坐标和非敏感控件定位，表单内容由各业务草稿负责。
const candidates='input,textarea,select,button,a[href],audio,[tabindex]'
function identifier(el){
 return el.id||el.getAttribute('data-p')||el.getAttribute('data-act')||el.getAttribute('data-focus')||el.getAttribute('aria-label')||el.name||el.getAttribute('href')||''
}
function remember(root){
 const el=document.activeElement
 if(!root.contains(el)||el===root)return
 const fields=Array.from(root.querySelectorAll(candidates))
 const saved={key:identifier(el),index:fields.indexOf(el),from:el.selectionStart,to:el.selectionEnd}
 // 记住来源页签内的通话，而不是依赖动态菜单、翻页按钮的 DOM 序号。
 const key=el.dataset.p||''
 if(key.startsWith('call:')||key.startsWith('pick:')){
  const ids=Array.from(root.querySelectorAll('.p-calls tr[data-id]'),row=>row.dataset.id)
  saved.call=key.split(':')[1]
  saved.row=ids.indexOf(saved.call)
  if(saved.row!==-1)saved.adjacent=[ids[saved.row+1],ids[saved.row-1]].filter(Boolean)
 }
 return saved
}
function refocus(root,saved,returning=false){
 if(!saved?.key)return
 const fields=Array.from(root.querySelectorAll(candidates))
 const usable=el=>el&&!el.disabled&&el.getClientRects().length>0
 const key=value=>fields.find(el=>identifier(el)===value&&usable(el))
 const prior=fields[saved.index]
 let el=usable(prior)&&identifier(prior)===saved.key?prior:key(saved.key)
 if(!el&&saved.call){
  const nearby=[saved.call,...(saved.adjacent||[])].map(id=>key('pick:'+id)).find(Boolean)
  const picks=fields.filter(x=>x.dataset.p?.startsWith('pick:')&&usable(x))
  el=nearby||picks[Math.max(0,Math.min(saved.row,picks.length-1))]||key('搜索通话')
 }
 if(!el)return
 el.focus({preventScroll:true})
 if(saved.call&&returning){
  // 改序或原行移出后，新焦点可能落在筛选区下方或表头背后。能看见时保持原坐标。
  const rect=el.getBoundingClientRect(),box=el.closest('[data-scroll]')
  const top=Math.max(0,document.querySelector('#workTabs')?.getBoundingClientRect().bottom||0,
   box?.querySelector('thead')?.getBoundingClientRect().bottom||0)
  const bottom=Math.min(innerHeight,box?.getBoundingClientRect().bottom||innerHeight)
  if(rect.top<top||rect.bottom>bottom)el.scrollIntoView({block:'center',inline:'nearest'})
 }
 if(saved.from!=null&&el.setSelectionRange)try{el.setSelectionRange(saved.from,saved.to)}catch{}
}
// 局部替换时不把焦点从输入框或播放器移走。只恢复在这次更新中被移除的控件。
export function keepControl(root,change){
 const original=document.activeElement
 const saved=remember(root)
 change()
 if(saved&&!original.isConnected)refocus(root,saved)
}
export function capture(root,view){
 if(root.inert)return
 view.y=window.scrollY
 const focused=remember(root)
 if(focused)view.focus=focused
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
 if(!keyboard)refocus(root,view.focus,true)
}
export function suspendAudio(){
 for(const audio of document.querySelectorAll('audio')){
  audio.pause()
  if(audio.getAttribute('src')?.startsWith('blob:'))URL.revokeObjectURL(audio.getAttribute('src'))
 }
}
