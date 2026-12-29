// 同版、同线路、同判据。只提交合成历史的 6 通，候选只进确认页。
const assert=require('node:assert/strict')
const {desk,hold}=require('../desk.cjs')
const tone=require('../../support/tone.cjs')

async function fixture(){
 const {post,get,packet,sample,register,seed,complete}=await import('../../support/instance.mjs')
 const targets=[]
 for(const side of ['A','B'])targets.push((await register('ECHO','范围 '+side)).id)
 const ids=[]
 for(const frequency of [.17231,.19472,.22745,.24183,.27185])ids.push((await sample(tone(frequency))).id)
 const group=await post('sets',{name:'乙丁戊 '+seed,samples:[ids[1],ids[3],ids[4]]})
 const input={title:'甲乙丙 '+seed,targets,samples:ids.slice(0,3),mode:'DIRECT',repeats:1}
 const {jobId}=await post('jobs',{...await packet(input),budget:0},202)
 const prior=await complete(jobId)
 assert.equal(prior.finished,6)
 const ref=await get('plan/reference?job='+jobId+'&candidate=B')
 const facts=await post('plan/steps',{...input,samples:group.samples})
 assert.equal(ref.rules,facts.rules);assert.equal(ref.routeHash,facts.routeHash)
 const common=ref.rows.filter(x=>{
  const i=facts.samples.indexOf(x.sample)
  return facts.steps.some(s=>s.sample===x.sample&&s.slot==='A'&&s.round===x.round)&&
   x.fingerprint===facts.fingerprints[i]&&x.a.input===facts.columns[0].inputs[i]
 })
 assert.deepEqual(common.map(x=>x.sample),[ids[1]])
 assert.equal(new Set(ref.rows.map(x=>x.a.input).filter(k=>facts.columns[0].inputs.includes(k))).size,1)
 return {targets,group,jobId,ref}
}

async function verify({jobId,targets,group,ref},width,height,theme){
 const {p,q,act,nav,draft,target,ready,preview,errors,sent,previews,close,reload}=await desk()
 const click=locator=>theme==='dark'?locator.press('Enter'):locator.click()
 const choose=id=>theme==='dark'?target(id).press('Space'):target(id).check()
 const done=()=>ready('#purpose[data-status=ready]')
 const open=async()=>{
  await click(q('#purpose [data-toggle]'))
  await q('#purposePanel:not([hidden])').waitFor()
  await done()
 }
 const heading=()=>q('#goalSummary').innerText()
 const mini=()=>q('#purpose [data-mini]').innerText()
 const checks=[]
 const confirm=async (step,expected,active)=>{
  const panel=await heading()
  await click(q('[data-goal=collapse]'))
  const card=await mini()
  const plan=await preview()
  const final=await q('#purposeConfirmed').innerText()
  for(const text of [panel,card,final]){
   for(const phrase of expected)assert.ok(text.includes(phrase),step+' 缺少 '+phrase+'\n'+text)
   assert.doesNotMatch(text,/跨批检查 . · 可配对/)
  }
  assert.ok(final.includes(card))
  assert.equal(await q('#confirm').evaluate(el=>el.scrollWidth>el.clientWidth+2),false)
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  assert.deepEqual(plan.samples,active.samples)
  assert.deepEqual(plan.targets,active.targets)
  assert.equal(plan.estimate,0)
  await p.keyboard.press('Escape')
  assert.deepEqual(await draft(),active)
  checks.push({step,panel,card,final,total:plan.total,estimate:plan.estimate})
  return plan
 }
 try{
  await p.setViewportSize({width,height});await p.emulateMedia({colorScheme:theme})
  await nav('new','#jobName')
  assert.equal(await q('html').getAttribute('data-theme'),theme)
  await click(act('use:'+group.id));await ready('#planSelection')
  for(const id of targets)await choose(id)
  const active=await draft()
  assert.deepEqual(active.samples,group.samples)
  assert.deepEqual(active.targets,targets)
  await open()
  await q('#purpose-reference option[value="'+jobId+'"]').waitFor({state:'attached'})
  await q('#purpose-reference').selectOption(jobId);await done()
  await click(q('[data-detail=matches] summary'))
  const matched=q('[data-lazy=matches] [data-status=matched]')
  await matched.first().waitFor()
  assert.equal(await matched.count(),1)
  assert.match(await matched.locator('td').nth(0).innerText(),/第 2 题 · 第 1 遍/)
  assert.match(await matched.locator('td').nth(1).innerText(),/第 1 题 · 第 1 遍/)
  assert.equal(await matched.locator('a').first().getAttribute('href'),'#trace/'+ref.rows[1].a.run+'/1')
  for(const state of ['current','prior'])assert.equal(await q('[data-lazy=matches] [data-status='+state+']').count(),2)
  const progress=q('[data-goal=progress]'),cut=q('#planCutoff')
  const wait=await hold(p,'**/api/plan/progress?*')
  await click(progress);await wait.received
  await cut.fill('3')
  const previous=await heading()
  await wait.finish()
  assert.equal(await cut.inputValue(),'3')
  assert.equal(await q('#planSlider').inputValue(),'3')
  assert.equal(await heading(),previous)
  await click(progress)
  await p.waitForFunction(()=>document.querySelector('#planCutoff').value==='6')
  assert.deepEqual(await draft(),active)
  const plan=await confirm('甲乙丙对乙丁戊',['跨批 · 原 A → 本次 A','匹配 1 题次','原 3 题次','本次 3 题次',
   '仅原批 2 题次','仅本次 2 题次','跨批共同独立输入 1 个','本次 A 对 B','可配对 3/3 题次','同批共同独立输入 3 个','专项观察'],active)
  assert.equal(plan.total,6)
  await open()
  await q('#purpose-reference').selectOption('');await done()
  assert.match(await heading(),/同批比较.*3\/3/)
  assert.doesNotMatch(await heading(),/跨批/)
  // 按原报告把 B 映射为执行基线 A。只核对候选，不发出任何通话。
  await nav('report/'+jobId+'/all?vs=B','[data-act=compare]')
  if(!await act('compare').isVisible())await click(q('.ivaExtra summary'))
  p.once('dialog',d=>d.accept())
  await click(act('compare'));await ready('#jobName')
  await choose(targets[0]);await done()
  const basis=await draft()
  assert.equal(basis.basisSlot,'B')
  const linked=['原 B → 本次 A','本次 A 引用 3 通，新发 0 通','本次 B 新发 3 通','仅引用']
  for(const k of ['compare','verify']){
   await reload('#jobName');await done();await open()
   await click(q('#purposePanel [data-kind='+k+']'));await done()
   const result=await confirm(k,linked,basis)
   assert.equal(result.total,3)
   const check=checks.at(-1)
   for(const text of [check.panel,check.card,check.final])assert.doesNotMatch(text,/同版复跑|同版重试/)
  }
  assert.deepEqual([sent,errors,previews.length],[[],[],3])
  console.log(JSON.stringify({test:'comparison',width,height,theme,checks,original:6,previewCount:previews.length,
   afterManual:3,withoutEdit:6,submitted:sent.length,errors}))
 } finally{await close()}
}

;(async()=>{
 const data=await fixture()
 for(const args of [[1366,768,'light'],[1920,1080,'dark']])await verify(data,...args)
 console.log('PASS 两批仅乙 1 题匹配，本次 3/3，候选不提交。纯引用和进度迟到经两档桌面重验。')
})().catch(e=>{console.error(e.stack.slice(0,720));process.exitCode=1})
