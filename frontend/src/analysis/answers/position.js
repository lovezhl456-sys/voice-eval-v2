// 只保留当前标签页的位置和控件。搜索原文仅在页面内存中保留，不持久化原声、转写和复核意见。
const searches=new Map()
export function positionKey(id,slot,page){
 return 'voice-review:'+location.pathname+':'+id+':'+slot+':'+page
}
export function previous(key){
 try{
  const p=JSON.parse(sessionStorage.getItem(key))
  if(!p||typeof p.id!=='string')return null
  return {...p,query:searches.get(key)||''}
 }catch{return null}
}
export function remember(key,{query,...data}){
 if(query)searches.set(key,query)
 else searches.delete(key)
 try{sessionStorage.setItem(key,JSON.stringify(data))}catch{}
}

export function revealEntry(list,node){
 const row=node?.closest('.ansEntry')
 if(!row)return
 const offset=row.getBoundingClientRect().top-list.getBoundingClientRect().top
 if(offset<0)list.scrollTop+=offset
 else if(offset+row.offsetHeight>list.clientHeight)list.scrollTop+=offset+row.offsetHeight-list.clientHeight
}

// 由实际工具条和剩余视口决定列表高度，处理矮屏、工具条折行和临时进度提示。
export function fitQueue(root,list){
 const column=list.closest('.ansQueue'),work=column.closest('.ansWork')
 function sync(){
  if(!list.isConnected)return
  const overhead=column.offsetHeight-list.offsetHeight
  const top=Math.max(0,work.getBoundingClientRect().top+scrollY)
  const height=Math.max(165,Math.min(735,Math.floor(innerHeight-top-overhead-10)))
  if(Math.abs(list.clientHeight-height)<1)return
  list.style.height=height+'px'
  revealEntry(list,list.querySelector('.isOpen'))
 }
 const observer=new ResizeObserver(sync)
 for(const el of root.querySelectorAll('.ansTop,.ansStats,.ansFocus,#ansNotice,.ansSearch,.ansSort,.ansKeys'))observer.observe(el)
 window.addEventListener('resize',sync)
 sync()
 return ()=>{observer.disconnect();window.removeEventListener('resize',sync)}
}
