// 只在隔离实例验证回声、迟到响应、意见变化和留出失效。日常服务不接收测试请求。
const assert=require('node:assert/strict')
const {desk}=require('../desk.cjs')
const tone=require('../../support/tone.cjs')

async function hold(page,pattern){
 let resume,arrived,finished
 const received=new Promise(resolve=>{arrived=resolve})
 const release=new Promise(resolve=>{resume=resolve})
 const done=new Promise(resolve=>{finished=resolve})
 await page.route(pattern,async route=>{
  const result=await route.fetch()
  arrived()
  await release
  await route.fulfill({response:result})
  finished()
 },{times:1})
 return {received,finish:async()=>{resume();await done;await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1)))))}}
}

async function run(){
 const {sample,register,seed,get,post,packet,complete}=await import('../../support/instance.mjs')
 const {heldSample}=await import('../../support/holdout.mjs')
 const [a,b,c]=await Promise.all(['A','B','C'].map(k=>register('ECHO','计划 '+k)))
 const ids=(await Promise.all([.1732,.2342,.3591].map(f=>sample(tone(f))))).map(s=>s.id)
 const held=await heldSample()
 const group=async (samples,i)=>post('sets',{name:'同题核对 '+seed+' '+i,samples})
 const one=await group(ids.slice(0,2),1),two=await group(ids.slice(1),2),third=await group([held],3)
 const old={mode:'DIRECT',samples:one.samples,targets:[a.id,b.id,c.id],repeats:1,title:'历史参照 '+seed}
 const {jobId}=await post('jobs',await packet(old),202)
 const report=await complete(jobId)
 assert.equal(report.finished,6)
 const ref='plan/reference?job='+jobId+'&candidate=C'
 const before=await get(ref)
 assert.equal(before.rows[0].b.target,c.id)
 assert.doesNotMatch(JSON.stringify(before),/"(caller|assistant|mixed|signature|text|transcript|stamp|expected|instruction|config)":/)
 const {p,q,act,ready,nav,draft,target,preview,sent,previews,errors,close}=await desk()
 const go=async id=>{await act('use:'+id).click();await ready('#planSelection')}
 const open=async()=>{await q('#purpose [data-toggle]').press('Enter');await q('#purposePanel').waitFor()}
 const done=()=>ready('#purpose[data-status=ready]')
 const tab=k=>q('#purposePanel [data-kind="'+k+'"]').press('Enter')
 const update=()=>q('#purposePanel [data-goal=refresh]').click()
 const heading=()=>q('#goalSummary').innerText()
 const body=()=>q('#purposePanel').innerText()
 const audit=[]
 p.on('request',request=>{if(request.url().includes('/api/'))audit.push(request.url().split('/api/')[1].split('?')[0])})
 let stage='同批三列'
 try{
  await nav('new','#jobName')
  await go(one.id)
  await target(a.id).check();await target(b.id).check();await target(c.id).check()
  assert.ok(!audit.includes('plan/steps'))
  await open();await done()
  assert.match(await heading(),/同批比较.*共同独立输入 2/)
  assert.equal(await q('#purpose-reference').inputValue(),'')
  await q('#purpose-reference option[value="'+jobId+'"]').waitFor({state:'attached'})
  await q('#purpose-reference').selectOption(jobId)
  await done()
  await q('#purpose-candidate').selectOption('C')
  await done()
  await q('#purpose-versus').selectOption('C')
  await done()
  assert.match(await heading(),/同版复跑/)
  assert.match(await body(),/原 C · .*计划 C/)
  assert.match(await body(),/原 A · .*计划 A/)
  assert.equal(await q('#purpose-side').inputValue(),'a')
  await tab('verify');await done()
  assert.match(await heading(),/无抢答.*不适用/)
  console.log('PASS 三列切换、历史候选 C 与受检 A、同版无原问题')
  stage='迟到的历史参照'
  const prior=await hold(p,'**/api/plan/reference?*')
  await q('#purpose-side').selectOption('b')
  await prior.received
  await q('#purpose-side').selectOption('a')
  await done()
  const active=await heading()
  await prior.finish()
  assert.equal(await heading(),active)
  assert.match(active,/原 A 版/)
  stage='迟到的同数换题'
  const heldSteps=await hold(p,'**/api/plan/steps')
  await q('#repeats').fill('2')
  await heldSteps.received
  await go(two.id);await done();await open()
  const next=await q('[data-answers]').innerText()
  await heldSteps.finish()
  assert.equal(await q('[data-answers]').innerText(),next)
  assert.deepEqual((await draft()).samples,two.samples)
  assert.match(next,/专项观察/)
  assert.match(next,/12 通/)
  stage='迟到的正式预检'
  const preflight=await hold(p,'**/api/preflight')
  await q('#preview').click()
  await preflight.received
  await q('#count [data-first]').first().click()
  await done()
  await preflight.finish()
  assert.equal(await q('dialog[open] #confirm').count(),0)
  assert.deepEqual((await draft()).targets,[b.id,a.id,c.id])
  assert.equal(audit.filter(x=>x==='preflight').length,1)
  assert.equal(sent.length,0)
  console.log('PASS 阻塞原响应再切侧、换同数不同题、重排版本。迟到的历史、步骤和预检均未生效')
  stage='失败重试'
  const saved=await draft()
  await p.route('**/api/plan/steps',route=>route.fulfill({json:{error:'合成错误'}}),{times:1})
  await update();await ready('#purpose[data-status=error]')
  assert.deepEqual(await draft(),saved)
  await q('#purposePanel [data-answers] [data-goal=refresh]').click();await done()
  assert.deepEqual(await draft(),saved)
  assert.equal(await q('[data-answers] [role=alert]').count(),0)
  stage='人工意见变化'
  const [oldCall]=await post('inspections/read',{ids:[report.rows[0].a.id],measure:true,detail:false})
  await preview()
  const ratings=Object.fromEntries(['intent','subject','conditions','coverage','grounding','context','clarification','correction'].map(k=>[k,'YES']))
  const value={outcome:'DIRECT',reviewer:'合成复核员',reason:'验证修订',seconds:11,ratings,rubricVersion:0,sampleGroup:'MANUAL',
    playback:'UNKNOWN',usefulMs:null,keyMs:null}
  await post('inspections/review',{run:oldCall.run,stamp:oldCall.stamp,turn:1,version:0,source:'',judge:'',value})
  assert.notEqual((await get(ref)).revision,before.revision)
  await q('#confirm button.primary').click()
  await q('dialog[open]').waitFor({state:'hidden'})
  await done()
  assert.equal(sent.length,0)
  assert.deepEqual(await draft(),saved)
  console.log('PASS 失败后重试保留草稿，确认后实际新增人工复核使旧确认失效')
  stage='正式条件及留出'
  await go(third.id);await done();await open()
  await tab('formal');await done()
  await q('#purposeGate summary').click()
  await q('#gateTrial [name=minInputs]').fill('123')
  await q('#gateTrial [type=submit]').click();await done()
  assert.match(await body(),/不足所选门槛 123/)
  assert.match(await body(),/说话人未知 1 题/)
  assert.match(await body(),/首测保护/)
  assert.ok(!audit.some(x=>x.includes('start')||x==='jobs'))
  const guard=await preview()
  assert.ok(guard.cohort.stamp)
  const rival={...old,samples:[held],targets:[b.id]}
  const ticket=await post('jobs',await packet(rival),202)
  await q('#confirm button.primary').click()
  await q('dialog[open]').waitFor({state:'hidden'})
  await done()
  assert.equal(sent.length,0)
  assert.match(await body(),/已使用 1 个录音组/)
  await complete(ticket.jobId)
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({test:'purpose-guards',source:jobId,late:['reference','steps','preflight'],previousApprovalReused:false,
    readRequests:audit.filter(x=>x.startsWith('plan/')).length,previewCount:audit.filter(x=>x==='preflight').length,submittedByPage:sent.length,
    modified:['opinion','holdout'],gate:123,errors}))
 }catch(error){
  console.log('反例所在步骤',stage,errors,(await q('#purpose,#error,#toast').allTextContents()).join(' ').slice(-250))
  throw error
 }finally{await close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
