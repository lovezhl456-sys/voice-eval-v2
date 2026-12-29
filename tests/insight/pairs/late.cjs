const assert=require('node:assert/strict')
const {workspace}=require('./workspace.cjs')
const {setTimeout:delay}=require('node:timers/promises')

// 拦截请求但先取真实回执，分别控制落库、响应抵达和浏览器展示的顺序。
function delayOne(){
 let next=null
 async function modify(route,path){
  if(!next?.when(path,route.request()))return route.continue()
  const item=next
  next=null
  const result=await route.fetch()
  item.received(result.status())
  await item.resume
  try{await route.fulfill({response:result})}
  catch(e){if(!item.aborted)throw e}
  finally{item.done()}
 }
 function set(when,aborted=false){
  const start=Promise.withResolvers(),resume=Promise.withResolvers(),done=Promise.withResolvers()
  next={when,aborted,received:start.resolve,done:done.resolve,resume:resume.promise}
  return {received:()=>Promise.race([start.promise,delay(8000,null,{ref:false}).then(()=>{throw Error('迟到响应未到达')})]),
   async release(){resume.resolve();await done.promise}}
 }
 return {set,modify}
}
async function run(){
 const {register}=await import('../../support/instance.mjs')
 const {sample,collect,state,define}=await import('./fixture.mjs')
 const items=await Promise.all([1,2,3].map(n=>sample(n)))
 const targets=await Promise.all(['A','B'].map(k=>register('ECHO','迟到核对'+k)))
 const job=await collect(items,targets.map(t=>t.id))
 for(let n=1;n<=3;n++)await define(job,n)
 const delayed=delayOne()
 const env=await workspace(job,{modify:delayed.modify})
 const {nav,q,ix,p,open,action,check,setReview,save}=env
 const tick=()=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1)))))
 const confirm=n=>q('#prTitle').filter({hasText:'第 '+n+' 题'}).waitFor()
 const readBack=()=>q('#pairNotice').filter({hasText:'未重发'}).waitFor()
 const result={test:'pairLate',job:job.id,checked:[]}
 try{
  await nav()
  const summary=delayed.set(x=>x==='api/inspections/pairs')
  await ix('pair:1').click()
  assert.equal(await summary.received(),200)
  await action('back').click()
  await open(2)
  await summary.release();await tick();await confirm(2)
  result.checked.push('旧摘要')
  const first=job.rows[0]
  const audio=delayed.set(x=>x==='api/audio/'+first.a.mixed,true)
  await action('prev').click()
  assert.ok([200,206].includes(await audio.received()))
  await action('side:b').click()
  await action('play:all').click()
  await p.waitForFunction(()=>document.querySelector('#pairAudio').currentTime>0)
  await audio.release();await tick()
  assert.ok((await q('#pairAudio').getAttribute('src')).endsWith(first.b.mixed))
  assert.equal(await q('[data-audio-error]:visible').count(),0)
  result.checked.push('旧音轨')
  const proof=delayed.set(x=>x==='api/inspections/read')
  await q('.pr-origin summary').click();await action('history').click()
  await proof.received();await action('skip').click();await confirm(2)
  await proof.release();await tick()
  assert.equal(await q('[data-versions]').innerText(),'')
  result.checked.push('旧历史')
  await setReview('PARTIAL')
  const saved=delayed.set(x=>x==='api/inspections/review')
  await q('#pairOpinion button[value=other]').click()
  assert.equal(await saved.received(),200)
  p.once('dialog',d=>d.accept())
  await q('dialog [data-act=close]').click()
  await open(3)
  await saved.release();await tick()
  await confirm(3)
  assert.equal(await q('[data-pair="side:a"]').getAttribute('aria-pressed'),'true')
  assert.equal((await state(job.rows[1].a.id)).opinions.length,1)
  result.checked.push('旧保存')
  await setReview('DIRECT');await save('other')
  await setReview('PARTIAL')
  const slow=delayed.set(x=>x==='api/inspections/read',true)
  await q('#pairOpinion button[value=next]').click()
  assert.equal(await slow.received(),200)
  assert.match(await q('#pairNotice').innerText(),/正在保存/)
  await confirm(3)
  p.once('dialog',d=>d.accept())
  await p.reload()
  await confirm(3)
  assert.match(await q('#pairNotice').innerText(),/读回中断/)
  await slow.release();await tick()
  assert.equal(await q('[data-reviewed]').count(),2)
  assert.ok(await q('#pairOpinion').evaluate(f=>f.inert))
  await action('list').click()
  assert.ok(await action('export').isDisabled())
  await action('back').last().click()
  await q('.ix-scope-alert').waitFor()
  await ix('acceptRange').click()
  await open(3)
  assert.equal(await q('#pairOpinion').evaluate(f=>f.inert),false)
  const recent=await state(job.rows[2].b.id)
  assert.equal(recent.opinions.length,1)
  assert.equal(env.posts.filter(x=>x.name==='inspections/review').length,3)
  result.checked.push('读回中断刷新')
  check();console.log(JSON.stringify(result))
 }finally{await env.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
