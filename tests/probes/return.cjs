const {isolated,ready,snapshot,button,input,ui}=require('./desktop.cjs')
const assert=require('node:assert/strict')
const focus=p=>p.evaluate(()=>({key:document.activeElement.dataset.p,y:scrollY,table:document.querySelector('.p-calls').scrollTop,
 tab:history.state.workTab,selected:document.querySelector('tr[aria-selected=true]')?.dataset.id}))
async function roundTrip(p){
 const pick=ui(p,'.p-calls [data-p^="pick:"]').last()
 const id=(await pick.getAttribute('data-p')).slice(5)
 await pick.focus()
 await p.keyboard.press('Enter')
 await button(p,'call:'+id).waitFor()
 assert.equal((await focus(p)).key,'pick:'+id)
 for(let i=0;i<4;i++){
  await p.keyboard.press('Tab')
  if((await focus(p)).key==='call:'+id)break
 }
 const before=await focus(p)
 assert.equal(before.key,'call:'+id)
 await p.keyboard.press('Enter')
 await ready(p,'probeCall')
 await button(p,'back').focus()
 await p.keyboard.press('Enter')
 await ready(p,'probes')
 const after=await focus(p)
 assert.deepEqual(after,before)
 await p.keyboard.press('Tab')
 const next=await focus(p)
 assert.equal(next.key,'repeat')
 assert.equal(next.table,before.table)
 assert.equal(next.y,before.y)
 console.log('键盘返回',before,after,next)
}
async function check({url,seed},page){
 const {target,order,shortFlow,submit,finish}=await import('./fixture.mjs')
 const {endpoint}=await import('./endpoint.mjs')
 const peer=await endpoint('键盘来源')
 try{
  const t=await target(peer),v=await shortFlow()
  peer.state.mode='busy'
  const ids=[]
  for(let i=0;i<10;i++)ids.push((await finish(await submit(await order(t,v)))).call.id)
  assert.equal(peer.calls.length,10)
  for(const width of [1366,1920]){
   const p=await page({viewport:{width,height:width===1366?768:1080},colorScheme:width===1366?'light':'dark'})
   await p.goto(url+'#probes')
   await ready(p,'probes')
   const source=await p.evaluate(()=>history.state.workTab)
   await input(p,'q').fill(seed)
   await input(p,'q').press('Enter')
   await ui(p,'.p-applied').waitFor()
   assert.equal(await ui(p,'.p-calls tr[data-id]').count(),8)
   await roundTrip(p)
   await button(p,'next').click()
   await button(p,'pick:'+ids[0]).waitFor()
   await roundTrip(p)
   await p.locator('#workTabs [data-copy]').click()
   await p.waitForFunction(id=>history.state.workTab!==id,source)
   await ready(p,'probes')
   await input(p,'q').fill(ids[0])
   await input(p,'q').press('Enter')
   await p.waitForFunction(()=>document.querySelectorAll('.p-calls tr[data-id]').length===1)
   await roundTrip(p)
   await p.locator('#workTabs [data-open="'+source+'"]').click()
   await ready(p,'probes')
   assert.equal((await focus(p)).selected,ids[0])
   assert.equal(await input(p,'q').inputValue(),seed)
   await snapshot(p,'原页焦点-'+width)
   await p.close()
  }
  console.log('通过 双列表、翻页、两种视口的来源页签、焦点和滚动位置')
 }finally{peer.close()}
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1})
