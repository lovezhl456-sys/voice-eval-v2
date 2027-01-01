const {isolated,ready,snapshot,button,input,ui}=require('./desktop.cjs')
const assert=require('node:assert/strict')
const {readFile}=require('node:fs/promises')

async function search(p,value){
 await input(p,'q').fill(value)
 await input(p,'q').press('Enter')
 await p.waitForFunction(q=>document.querySelector('.p-applied')?.textContent.includes(q),value)
}
async function download(p){
 const saved=p.waitForEvent('download')
 await button(p,'export').click()
 return JSON.parse(await readFile(await (await saved).path()))
}
async function check(instance,page){
 const {url,waitFor,seed}=instance
 const {target,clip,lock,submit,order,finish,read,write}=await import('./fixture.mjs')
 const {endpoint}=await import('./endpoint.mjs')
 const peer=await endpoint('原行同步')
 try{
  const t=await target(peer),part=await clip('同步 '+seed)
  const version=await lock({baseRevision:0,title:'归档与下载 '+seed,steps:[{text:part.text,clipId:part.id,gapMs:60}],tailMs:5200})
  const p=await page()
  await p.goto(url+'#probes')
  await ready(p,'probes')
  for(const mode of ['silent','normal']){
   peer.state.mode=mode
   const ticket=await submit(await order(t,version))
   const request=await waitFor('probes/requests/'+ticket.requestId,x=>x.state==='RUNNING')
   const id=request.callId
   await search(p,id)
   await ui(p,'tr[data-id="'+id+'"]').filter({hasText:'发送中'}).waitFor()
   await ui(p,'[data-summary]').filter({hasText:'发送中'}).waitFor()
   assert.ok((await ui(p,'.p-stats').innerText()).includes('在途 1'))
   const q=input(p,'q')
   await q.fill('尚未应用 '+seed)
   await q.evaluate(x=>x.setSelectionRange(1,4))
   if(mode==='silent'){
    // 客户端一次只读请求断线。恢复只读同一通，不得重放命令。
    await p.route('**/probes/calls/window?*',r=>r.abort(),{times:1})
    await ui(p,'[data-connection-status]:visible').waitFor()
   }else await write('requests/'+ticket.requestId+'/stop',{})
   const {call,report}=await finish(ticket)
   assert.equal(call.result,mode==='silent'?'COMPLETED':'STOPPED')
   const outcome=mode==='silent'?'完整送帧':'主动停止'
   const row=ui(p,'tr[aria-selected=true]')
   await row.filter({hasText:outcome}).waitFor()
   await ui(p,'[data-summary]').filter({hasText:outcome}).waitFor()
   await ui(p,'[data-connection-status]').waitFor({state:'hidden'})
   assert.equal(await row.getAttribute('data-id'),id)
   assert.ok((await ui(p,'.p-stats').innerText()).includes('在途 0'))
   assert.equal(await q.inputValue(),'尚未应用 '+seed)
   assert.ok(await q.evaluate(x=>x===document.activeElement&&x.selectionStart===1&&x.selectionEnd===4))
   const api=await read('calls/export?id='+id)
   const file=await download(p)
   assert.deepEqual(file.totals,api.totals)
   assert.deepEqual(file.calls,api.calls)
   assert.equal(file.calls[0].sent,call.sent)
   assert.equal(file.calls[0].recording,call.recording)
   assert.equal(file.totals.complete,mode==='silent'?1:0)
   const item=file.calls[0],timing=item.timing
   const scope=await read('calls?id='+id)
   assert.deepEqual(scope.rows[0].timing,timing)
   assert.deepEqual(call.timing,timing)
   assert.equal(item.dialLagMs,call.dialMs-call.dueMs)
   assert.equal(item.unsent,call.total-call.sent)
   assert.equal(timing.legacy,false)
   assert.equal(timing.stop,null)
   for(const k of ['guardMs','overGuard','clock','maxLagUs','p95LagUs','p99LagUs','startLagUs','ackToOriginUs','hangupUs','byeSentUs'])
    assert.equal(timing[k],report.timing[k],k)
   for(const privateField of ['sentUs','arrivalUs','rxTrace','pcmHash','payloadHash','ssrc','notice','uri','name'])
    assert.ok(!Object.hasOwn(timing,privateField),privateField)
   assert.ok(!JSON.stringify(file).includes('127.0.0.1'))
   // 退出筛选的回听详情与列表、统计、文件隔离。返回最新轨道状态以便播放器释放失效声道。
   const detached=await read('calls/window?id='+id+'&result=MEDIA&locate='+id+'&pinned=1&collect=1')
   assert.equal(detached.detail.call.id,id)
   assert.equal(detached.detail.call.recording,call.recording)
   assert.equal(detached.page.totals.total,0)
   assert.deepEqual(detached.download.calls,[])
   assert.equal((await read('calls/window?watch='+detached.revision)).page,null)
   for(const text of [id.slice(0,6),id.slice(0,8),id.slice(0,8).toUpperCase()]){
    const ids=(await read('calls?q='+text)).rows.map(r=>r.id)
    assert.ok(ids.includes(id))
   }
   await snapshot(p,mode==='silent'?'无声自动归档与下载':'主动停止自动归档与下载')
   console.log(mode,id,call.result,call.delivery,call.recording,call.sent,file.totals)
  }
  const media=await submit(await order(t,version))
  const {callId}=await waitFor('probes/requests/'+media.requestId,x=>x.state==='RUNNING')
  await input(p,'result').selectOption('MEDIA')
  await search(p,callId)
  await ui(p,'tr[data-id="'+callId+'"]').waitFor()
  await write('requests/'+media.requestId+'/stop',{})
  await finish(media)
  await ui(p,'[data-outside]:visible').waitFor()
  assert.equal(await ui(p,'.p-calls tbody tr').count(),0)
  assert.ok((await ui(p,'[data-outside]').innerText()).includes(callId.slice(0,8)))
  assert.equal((await download(p)).calls.length,0)
  assert.equal(peer.calls.length,3)
  await snapshot(p,'退出筛选范围')
  console.log('通过 在途修订、无声和停止、断线恢复、未应用条件、短号、退出筛选、统计与实际下载')
 }finally{peer.close()}
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1})
