// 只有这些字段属于 Plan.Input。旧草稿可能还带有预算、签名或上次提交编号。
export function planInput(data={}){
 const {title='',mode='DIRECT',samples=[],targets=[],repeats=1,basis,basisSlot,selection}=data
 return {title,mode,samples:[...samples],targets:[...targets],repeats,
  ...(basis?{basis,basisSlot}:{}),
  ...(selection?{selection:{job:selection.job,runs:[...(selection.runs||[])]}}:{})}
}
export const protectedPlan=p=>!!(p.basis||p.selection||p.mode==='INBOUND')
export const hasPlan=p=>!!(protectedPlan(p)||p.title||p.samples.length||p.targets.length||p.mode!=='DIRECT'||p.repeats!==1)
export const sameOrder=(a,b)=>a.length===b.length&&a.every((v,i)=>b[i]===v)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function samePlan(a,b){
 return a.title===b.title&&a.mode===b.mode&&a.repeats===b.repeats&&a.basis===b.basis&&a.basisSlot===b.basisSlot&&
  sameOrder(a.samples,b.samples)&&sameOrder(a.targets,b.targets)&&same(a.selection,b.selection)
}
const key='vl-draft',meta='vl-draft-state',edit='vl-draft-edit'

// 只保留同一标签页的已应用计划、上一次应用前的计划和一个尚未应用的编辑。
export function createDraftStore(storage){
 function read(name){
  try{return JSON.parse(storage.getItem(name))}catch{return null}
 }
 const raw=read(key)
 const draft=planInput(raw||{})
 // 旧工作台曾把整个对象写入存储。重新打开时只保留可编辑字段。
 if(raw&&!same(raw,draft))storage.setItem(key,JSON.stringify(draft))
 let accepted=planInput(draft)
 const initial=p=>({name:p.title?'legacy':'auto'})
 let state=read(meta)||{revision:0,info:initial(draft)}
 function assign(data){
  for(const k of Object.keys(draft))delete draft[k]
  Object.assign(draft,planInput(data))
 }
 function write(data,next,discard=false){
  const old=storage.getItem(meta)
  try{
   storage.setItem(meta,JSON.stringify(next))
   storage.setItem(key,JSON.stringify(data))
  }catch{
   assign(accepted)
   if(old===null)storage.removeItem(meta)
   else storage.setItem(meta,old)
   throw Error('本标签页未能保存草稿，原计划仍保留。请检查浏览器存储后重试。')
  }
  if(discard)storage.removeItem(edit)
  accepted=data
  state=next
  assign(data)
 }
 function save(manual=false){
  const next=planInput(draft)
  const info=manual?{...state.info,name:next.title.trim()?'manual':'auto'}:state.info
  if(samePlan(accepted,next)&&same(info,state.info)&&storage.getItem(key)!==null)return
  write(next,{revision:state.revision+1,info,...(state.undo?{undo:{...state.undo,dirty:true}}:{})})
 }
 // 目的和参照独立于可提交输入。仅改变分析设置，不占用一次换题撤销。
 function purpose(value){
  if(same(value,state.info.purpose))return
  const info={...state.info,purpose:value}
  write(accepted,{...state,revision:state.revision+1,info})
 }
 function replace(data,info){
  const next=planInput(data)
  if(samePlan(next,accepted)&&same(info,state.info))return
  const undo=hasPlan(accepted)?{plan:accepted,info:state.info}:null
  write(next,{revision:state.revision+1,info,undo})
 }
 function forget(){
  write(accepted,{revision:state.revision+1,info:state.info},true)
 }
 function clear(){
  write(planInput(),{revision:state.revision+1,info:initial({})},true)
 }
 function undo(confirmed=false){
  const previous=state.undo
  if(!previous||previous.dirty&&!confirmed)throw Error('计划已有后续编辑，请先核对要恢复的内容。')
  write(planInput(previous.plan),{revision:state.revision+1,info:previous.info})
 }
 // 浏览历史只存一次访问的标记。清空、提交或应用后，后退不能复活之前的选择。
 const positionsBySource=new WeakMap()
 function begin(token){
  const item=read(edit)
  if(item?.token===token&&item.base&&Array.isArray(item.order)){
   const {order,...source}=item
   return {...source,ids:order.map(k=>Number.isInteger(k)?source.base.samples[k]:k)}
  }
  return {token,revision:state.revision,base:planInput(accepted),info:state.info,ids:[...accepted.samples]}
 }
 function current(item){
  return item.revision===state.revision&&samePlan(item.base,accepted)&&samePlan(draft,accepted)
 }
 function stage(item,ids,group=null,persist=true){
  if(!current(item))throw Error('来源草稿已变化，请按当前计划重新选题。')
  const {token,revision,base,info}=item
  const originGroup=group||item.originGroup
  if(!persist)return {...item,ids,group,originGroup}
  if(!positionsBySource.has(base))positionsBySource.set(base,new Map(base.samples.map((id,i)=>[id,i])))
  const positions=positionsBySource.get(base)
  // 复用原清单的序号，新增项才保存标识。还原和比较始终使用稳定的用例标识。
  const order=ids.map(id=>positions.get(id)??id)
  try{storage.setItem(edit,JSON.stringify({token,revision,base,info,group,originGroup,order}))}
  catch{throw Error('暂选未能保存，请检查本标签页的可用存储。')}
  return {...item,ids,group,originGroup}
 }
 function cancel(token){
  if(!token||read(edit)?.token===token)storage.removeItem(edit)
 }
 return {draft,get info(){return state.info},get revision(){return state.revision},get previous(){return state.undo},
  save,purpose,replace,clear,forget,undo,begin,current,stage,cancel}
}
