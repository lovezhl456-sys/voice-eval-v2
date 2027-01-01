// 序号上界只定义“本次查到哪些通话”。修订号跟踪其后发生的送帧、归档和可用性变更。
export function follow(ctx,{scope,apply,page,known,commit}){
 const {data}=ctx
 const banner=ctx.body.querySelector('[data-connection-status]')
 let epoch=0,timer,busy=false,last=0,closed=false
 function connected(ok){
  banner.hidden=ok
  if(ok)last=Date.now()
  else banner.textContent='通话记录同步中断，正在恢复。'+(last?'上次更新 '+new Date(last).toLocaleTimeString():'')
 }
 function schedule(){
  clearTimeout(timer)
  if(closed||!ctx.alive())return
  const current=page()
  const live=current?.totals.active||current?.rows.some(row=>row.recording==='PENDING')
  timer=setTimeout(()=>sync(),live||!banner.hidden?700:1600)
 }
 function invalidate(){
  busy=false;epoch++;schedule()
 }
 async function query(restart,cursor,locate,next){
  const ticket=++epoch
  busy=true
  const params=new URLSearchParams({...scope(next),limit:8,cursor,locate:locate||''})
  if(restart)params.delete('upper')
  const offset=next.restore?.offset??data.offset
  if(locate&&offset)params.set('fallback',offset)
  try{
   const result=await ctx.read('calls?'+params)
   if(!ctx.alive()||ticket!==epoch)return
   connected(true);commit(next)
   await apply(result,null,locate,false,next.restore)
  }catch(e){
   if(ticket!==epoch||!ctx.alive())return
   if(e.offline||e.status>=500)connected(false)
   throw e
  }finally{if(ticket===epoch){busy=false;schedule()}}
 }
 async function sync(force=false,collect=false){
  if(closed||!ctx.alive())return
  if(!force&&(busy||document.hidden)){schedule();return}
  if(!page()){
   if(!busy)await query(false,'',data.selected,{applied:data.filters||{},overlay:data.lateScope}).catch(()=>connected(false))
   return
  }
  const ticket=++epoch
  busy=true
  const current=page(),locate=data.selected||''
  const params=new URLSearchParams({...scope(),limit:8,locate,fallback:current.offset})
  if(locate)params.set('pinned','1')
  if(collect)params.set('collect','1')
  if(!force&&(!locate||known()!=null)){
   params.set('watch',current.revision)
   if(locate)params.set('known',known())
  }
  try{
   const result=await ctx.read('calls/window?'+params)
   if(ticket!==epoch||!ctx.alive())return
   connected(true)
   if(result.page)await apply(result.page,result.detail,locate,true)
   if(ticket===epoch&&collect)return result.download
  }catch(e){
   if(ticket!==epoch||!ctx.alive())return
   connected(false)
   if(force)throw e
  }finally{if(ticket===epoch){busy=false;schedule()}}
 }
 const resume=()=>{if(!document.hidden&&!busy)sync()}
 document.addEventListener('visibilitychange',resume)
 window.addEventListener('online',resume)
 ctx.cleanup(()=>{
  closed=true;epoch++;clearTimeout(timer)
  document.removeEventListener('visibilitychange',resume)
  window.removeEventListener('online',resume)
 })
 return {query,sync,invalidate}
}

// 只保存服务端列白名单生成的通话表。视图中的地址、线路与原始证据都不进入下载文件。
export function saveDownload({definition,totals,calls}){
 if(calls.length!==totals.total)throw Error('记录范围与下载明细不符，请再次下载')
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify({calls,totals,definition},null,2)],{type:'application/json'}))
 link.download='固定拨测-脱敏记录.json'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),500)
}
