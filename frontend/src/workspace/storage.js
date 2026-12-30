// 用户窗口内可恢复的会话状态。浏览器禁用存储时仍保留当前内存中的工作。
const memory=new Map()
let unavailable=false
export function warnStorage(){
 unavailable=true
 const node=document.querySelector('#tabStorage')
 if(node)node.hidden=false
}
export function read(key){
 try{return unavailable&&memory.has(key)?memory.get(key):sessionStorage.getItem(key)??memory.get(key)??null}
 catch{warnStorage();return memory.get(key)??null}
}
export function store(key,value){
 memory.set(key,value)
 try{sessionStorage.setItem(key,value);return true}
 catch{warnStorage();return false}
}
export function remove(key){
 memory.delete(key)
 try{sessionStorage.removeItem(key)}catch{warnStorage()}
}
export const canRestore=()=>!unavailable
const planKeys=['vl-draft','vl-draft-state','vl-draft-edit']
const prefix=(id,key)=>'vl-work:'+location.pathname+':'+id+':'+key
export function planStorage(id){
 // 默认草稿继续镜像原有键，旧工作流和回退版本均可读。副本有独立键。
 const primary=id==='primary'
 const marker=prefix(id,'migrated')
 if(primary&&!read(marker)){
  let ok=true
  for(const key of planKeys){
   const value=read(key)
   if(value!==null)ok=store(prefix(id,key),value)&&read(prefix(id,key))===value&&ok
  }
  if(ok)store(marker,'1')
 }
 return {
  getItem:key=>read(prefix(id,key)),
  setItem(key,value){
   // 无法写入时由工作区在切换和关窗前提醒，不能让旧草稿阻断整个入口。
   store(prefix(id,key),value)
   if(primary)store(key,value)
  },
  removeItem(key){remove(prefix(id,key));if(primary)remove(key)}
 }
}
export function copyPlan(from,to){
 for(const key of planKeys.slice(0,2)){
  const raw=read(prefix(from,key))
  if(raw!=null)store(prefix(to,key),raw)
 }
}
export function forgetPlan(id){
 if(id&&id!=='primary')for(const key of planKeys)remove(prefix(id,key))
}
