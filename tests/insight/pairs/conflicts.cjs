const assert=require('node:assert/strict')
const {workspace}=require('./workspace.cjs')

// 两个同源标签分别取票。后提交的一侧必须先核对新版本。
async function run(){
 const {register,post}=await import('../../support/instance.mjs')
 const {sample,collect,state,define}=await import('./fixture.mjs')
 const items=await Promise.all([1,2,3].map(n=>sample(n)))
 const systems=await Promise.all(['A','B'].map(x=>register('ECHO','并发核对 '+x)))
 const job=await collect(items,systems.map(t=>t.id))
 for(let n=1;n<=3;n++)await define(job,n)
 const a=await workspace(job)
 const b=await workspace(job,{context:a.p.context()})
 const title=(env,n)=>env.q('#prTitle').filter({hasText:'第 '+n+' 题'}).waitFor()
 const review=async(env,k)=>{
  await env.q('#ixRule summary').click()
  await env.q('#ixRuleForm [name=intent]').fill(k)
  await env.q('#ixRuleForm [name=append]').check()
 }
 const writeRule=async(env)=>{
  const wait=env.p.waitForResponse(r=>r.url().endsWith('inspections/rubric'))
  await env.q('#ixRuleForm button').click()
  const res=await wait
  if(res.ok())await env.q('#pairNotice').filter({hasText:'已读回'}).waitFor()
  else await env.q('#pairNotice.pr-alert').waitFor()
  return res.status()
 }
 try{
  await a.nav();await b.nav()
  await a.open(1);await b.open(1)
  await b.setReview('OFF_TOPIC','标签二的输入')
  await a.setReview('DIRECT')
  await a.save()
  assert.equal(await b.save(),400)
  await b.action('check').click()
  await b.action('restoreDraft').waitFor()
  assert.match(await b.q('#pairConflict+.pr-alert,#pairOpinion ~ .pr-alert').first().innerText(),/意见 v0 → v1/)
  assert.equal(await b.field('reason').inputValue(),'合成意见')
  await b.action('restoreDraft').click()
  assert.equal(await b.field('reason').inputValue(),'标签二的输入')
  await b.save()
  const s=await state(job.rows[0].a.id)
  assert.deepEqual(s.opinions.map(x=>x.value.outcome),['OFF_TOPIC','DIRECT'])
  await a.action('skip').click();await b.action('skip').click()
  await title(a,2);await title(b,2)
  await review(b,'未提交的第二版')
  await review(a,'另一个窗口已改要点')
  assert.equal(await writeRule(a),200)
  assert.equal(await writeRule(b),400)
  await b.action('check').click();await b.action('restoreDraft').waitFor()
  assert.match(await b.q('#ixRule .pr-alert').innerText(),/要点 v1 → v2/)
  await b.action('restoreDraft').click()
  const append=b.q('#ixRuleForm [name=append]')
  assert.equal(await append.isChecked(),false)
  assert.equal(await b.q('#ixRuleForm [name=intent]').inputValue(),'未提交的第二版')
  await append.check();assert.equal(await writeRule(b),200)
  const rules=(await state(job.rows[1].a.id)).rubrics
  assert.deepEqual(rules.map(r=>r.revision),[3,2,1])
  await a.setReview('DIRECT')
  assert.equal(await a.save(),400)
  await a.action('check').click()
  await a.action('dropDraft').click()
  assert.equal((await state(job.rows[1].a.id)).opinions.length,0)
  await a.action('skip').click();await title(a,3)
  const run=job.rows[2].a.id,pin=await state(run)
  const mark=a.posts.find(x=>x.name==='inspections/review').body
  const base={...mark,run,stamp:pin.stamp,turn:1,version:0}
  for(const change of [{stamp:'expired'},{source:'stale'},{judge:'old'},{turn:2},{run:job.rows[2].b.id}]){
   await post('inspections/review',{...base,...change},400)
  }
  assert.equal((await state(run)).opinions.length,0)
  a.check();b.check()
  console.log(JSON.stringify({test:'pairConflict',job:job.id,tabs:2,opinions:[2,1],rubrics:[3,2,1],blocked:['意见过期','要点过期','意见依赖旧要点','证据戳','本机定位','判据','轮次','原投递'],autoRetried:0}))
 }finally{await a.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
