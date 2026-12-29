const assert=require('node:assert/strict')
const {desktop}=require('./desktop.cjs')
async function main(){
 const {get,post,sample,seed}=await import('../support/instance.mjs')
 const {loopback}=await import('../support/loopback-audio.mjs')
 const {targets,submit,finish}=await import('./fixture.mjs')
 const sources=await Promise.all([0,1,2].map(side=>loopback('STREAM',{frame(a,n){
  if(n===4){
   a.start()
   if(side===2){
    a.audio(1440);a.cancel(undefined,true);a.start('other')
    a.audio(240,-1200,{key:'other'});a.done('other')
   }else{a.audio(480);a.done()}
  }
 }})))
 let job
 try{
  const systems=await targets(sources.map(s=>['STREAM',s]))
  const id=await submit([(await sample()).id],systems)
  const r=await finish(id);assert.equal(r.status,'COMPLETED')
  job=await get('jobs/'+id+'?candidate=C')
 }finally{sources.forEach(s=>s.close())}
 const t=job.rows[0].b
 const {id:panel}=await post('blind',{runs:[t.id],name:'隐藏计量 '+seed})
 assert.ok(!('result' in await get('calls/'+t.id+'?panel='+panel)))
 let failFirstRead=true
 const w=await desktop({keyboard:true,theme:'dark',intercept:(route,path)=>{
  if(failFirstRead&&path==='api/calls/'+t.id){
   failFirstRead=false
   return route.fulfill({status:503,json:{message:'合成详情读取失败'}})
  }
  return route.continue()
 }})
 const {p,q,press,ready}=w
 try{
  await w.report(job.id,'C')
  await press('[data-act="filter:audioCleared"]')
  const data=await w.download('[data-act="exportPlayout"]')
  assert.equal(data.distinctCalls,2)
  const col=data.rows[0].calls[1]
  assert.equal(col.column,'C');assert.equal(col.originalColumn,'C')
  assert.equal(col.measurement.total.cleared,960)
  assert.doesNotMatch(JSON.stringify(data),/fixture_private_id|127\.0\.0\.1|[a-f0-9]{32}/)
  assert.ok(!JSON.stringify(data).includes(t.id))
  await w.fit()
  const selector='#details .po-jump[href*="'+t.id+'"]'
  await press(selector);await ready('main [data-act=retry]')
  assert.match(await q('main').innerText(),/合成详情读取失败/)
  assert.equal(await q('#poDownload').count(),0)
  await press('main [data-act=retry]');await ready('.po-panel')
  // 只接收上面这一次故意拒绝的读取及浏览器相应的控制台记录。
  const errors=w.errors.splice(0)
  assert.equal(errors.filter(e=>e[0]===503&&e[1].endsWith('/api/calls/'+t.id)).length,1)
  assert.ok(errors.every(e=>e[0]===503||typeof e==='string'&&e.includes('503 (Service Unavailable)')))
  await q('.traceReturn').waitFor()
  await press('.po-panel summary');await w.fit()
  assert.match(await q('.po-panel').innerText(),/替换/)
  assert.deepEqual((await w.download('#poDownload')).measurement,col.measurement)
  await press('#tracePeer button')
  await q('#tracePeer button').filter({hasText:'切到 C'}).waitFor()
  await press('.traceReturn');await ready(selector)
  assert.ok(p.url().includes('/audioCleared?vs=C'))
  await p.waitForFunction(s=>document.activeElement===document.querySelector(s),selector)
  await w.nav('blind/'+panel+'/'+t.id+'~1','main audio')
  assert.equal(await q('.po-panel,.po-report,.po-jump').count(),0)
  assert.doesNotMatch(await q('main').innerText(),/截止待播|写入助手轨|采集与播放|累计入队/)
  w.check()
  console.log('原 C 投递、清除明细、脱敏下载、详情失败重试、键盘切侧、返回范围与盲评隔离通过')
 }finally{await w.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
