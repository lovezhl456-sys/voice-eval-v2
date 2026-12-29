// 实际运行三列、多遍和多轮，按原始投递核验当前两列和跨批引用。
const assert=require('node:assert/strict')
const {workspace}=require('./workspace.cjs')
async function run(){
 const {register,get}=await import('../../support/instance.mjs')
 const {sample,collect,define,state,mark}=await import('./fixture.mjs')
 const items=[await sample(1),await sample(2,'','MULTI'),await sample(3,'','HOLD')]
 const targets=await Promise.all(['A','B','C'].map(x=>register('ECHO','多遍'+x)))
 const job=await collect(items,targets.map(t=>t.id),2)
 const ac=await get('jobs/'+job.id+'?candidate=C')
 assert.ok(ac.paired&&ac.candidate==='C')
 const find=(sample,round)=>ac.rows.find(r=>r.sample===sample&&r.round===round)
 const single=find(items[0],2),multi=find(items[1],1),hold=find(items[2],1)
 const number=r=>ac.rows.indexOf(r)+1
 for(const item of [single,multi])await define(ac,number(item))
 await define(ac,number(multi),2)
 for(const item of [single,multi]){
  await mark(item.a.id,'DIRECT')
  if(item===multi)await mark(item.b.id,'GENERAL')
 }
 for(const c of [multi.a,multi.b])assert.equal((await state(c.id)).scan.turns.length,2)
 const cSecond=await state(single.b.id)
 const t=cSecond.scan.turns[0]
 assert.ok(t.voiceMs>=t.endMs)
 const env=await workspace(ac,{candidate:'C'})
 const {p,q,nav,action,open,field,setReview,save,exportList,check}=env
 try{
  await nav()
  await open('list')
  const start=await exportList()
  assert.deepEqual(start.lists.both.numbers,[])
  assert.equal(start.items.length,6);assert.equal(start.inputs,3);assert.equal(start.runs,12)
  await action('open:'+number(single)).click()
  await q('[data-pair="side:b"][aria-pressed=true]').waitFor()
  assert.match(await q('#prTitle').innerText(),/第 2 遍/)
  assert.match(await q('.pr-switch').innerText(),/C 侧/)
  assert.equal(await q('.pr-origin').evaluate((x,id)=>x.textContent.includes(id),single.b.id),true)
  await setReview('DIRECT')
  for(const [key,at]of [['usefulMs',t.voiceMs+60],['keyMs',t.voiceMs+100]]){
   await q('#pairAudio').evaluate(async(a,ms)=>{
    if(a.readyState<1)await new Promise(ok=>a.addEventListener('loadedmetadata',ok,{once:true}))
    a.currentTime=ms/1000
   },at)
   await q('[data-stamp="'+key+'"]').click()
   assert.equal(Number(await field(key).inputValue()),at)
  }
  await save('save')
  const saved=await state(single.b.id)
  assert.deepEqual(saved.opinions.map(v=>[v.turn,v.value.usefulMs,v.value.keyMs]),[[1,t.voiceMs+60,t.voiceMs+100]])
  assert.equal((await state(job.rows[number(single)-1].b.id)).opinions.length,0)
  assert.equal((await state(find(items[0],1).b.id)).opinions.length,0)
  await action('list').click()
  const filled=await exportList()
  assert.deepEqual(filled.lists.both.numbers,[number(single)])
  await action('open:'+number(multi)).click()
  assert.equal(await q('#pairTurn').inputValue(),'2')
  await setReview('OFF_TOPIC');await save('other')
  await action('list').click()
  assert.deepEqual((await exportList()).lists.both.numbers,[number(single)])
  await action('open:'+number(multi)).click()
  await q('[data-pair="side:b"][aria-pressed=true]').waitFor()
  assert.equal(await q('#pairTurn').inputValue(),'2')
  await setReview('PARTIAL');await save()
  await action('list').click()
  const final=await exportList()
  assert.deepEqual(final.lists.both.numbers,[number(single),number(multi)].sort((a,b)=>a-b))
  await action('open:'+number(hold)).click()
  assert.match(await q('.pr-current').innerText(),/实答要求/)
  assert.equal(await field('usefulMs').count(),0)
  assert.equal(await q('#pairOpinion .ix-dim').count(),0)
  check()
  const basis=await collect([items[0]],[targets[1].id],2,{basis:job.id,basisSlot:'C'})
  assert.equal(basis.rows[1].a.id,single.b.id)
  const second=await workspace(basis)
  try{
   await second.nav();await second.open('list')
   const data=await second.exportList()
   assert.equal(data.totals.referenced,2)
   assert.equal(data.inputs,1)
   assert.equal(data.items[1].sides[0].sourceSlot,'C')
   assert.equal(data.items[1].sides[0].turns[0].explicit,true)
   assert.deepEqual(data.lists.both.numbers,[])
   await second.action('open:2').click()
   assert.match(await second.q('.pr-switch').innerText(),/引用 · 原 C/)
   second.check()
   console.log(JSON.stringify({test:'pairVariants',job:job.id,basis:basis.id,inputs:final.inputs,runs:final.runs,
    before:start.lists.both.numbers,oneRound:filled.lists.both.numbers,allTurns:final.lists.both.numbers,
    marked:[t.voiceMs+60,t.voiceMs+100],references:data.totals.referenced,unrelatedB:0,originalC:true}))
  }finally{await second.close()}
 }finally{await env.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
