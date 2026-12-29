// 合成静音与长间隔来自真实回环 WAV。缺失轨和媒体请求失败只在独立浏览器中注入。
const {workspace}=require('./workspace.cjs')
const {createServer}=require('node:http')
const tone=require('../../support/tone.cjs')
const assert=require('node:assert/strict')
async function run(){
 const {register,post}=await import('../../support/instance.mjs')
 const {collect,sample,define,state}=await import('./fixture.mjs')
 const blank=tone(.178);blank.fill(0,44)
 const separated=Buffer.concat([tone(.11),Buffer.alloc(1600*32),tone(.14).subarray(44)])
 separated.writeUInt32LE(separated.length-8,4);separated.writeUInt32LE(separated.length-44,40)
 const server=createServer((req,res)=>{
  req.resume()
  res.setHeader('Content-Type','audio/wav')
  res.end(req.url==='/quiet'?blank:separated)
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const route='http://127.0.0.1:'+server.address().port
 let job
 try{
  const targets=await Promise.all(['gap','quiet'].map(k=>register('WAV','回环音轨 '+k,{answer:route+'/'+k})))
  job=await collect([await sample(1)],targets.map(v=>v.id))
 }finally{server.close()}
 await define(job,1)
 const row=job.rows[0],left=await state(row.a.id),right=await state(row.b.id)
 const gap=left.scan.quality.assistant.maxGapMs
 assert.ok(gap>=1400)
 assert.equal(right.scan.turns[0].voiceMs,null)
 const env=await workspace(job)
 const {p,q,nav,open,action,save,field,check}=env
 try{
  await nav();await open(1)
  assert.match(await q('.pr-sound').innerText(),/复听空白处/)
  await q('.pr-warn button[data-at]').click()
  await p.waitForFunction(()=>document.querySelector('#pairAudio').currentTime>0)
  await q('#pairAudio').evaluate(a=>a.pause())
  assert.equal(await field('playback').inputValue(),'UNKNOWN')
  await env.setReview('PARTIAL','合成反例，仅用来核对结尾缺失记录')
  await field('playback').selectOption('CUT')
  await save('other')
  assert.equal((await state(row.a.id)).opinions[0].value.playback,'CUT')
  assert.equal(await field('usefulMs').isDisabled(),true)
  assert.deepEqual(await field('outcome').locator('option').evaluateAll(a=>a.map(x=>x.value)),['UNKNOWN','NO_AUDIO'])
  const body={run:right.run,stamp:right.stamp,turn:1,version:0,source:'',judge:'',value:{sampleGroup:'MANUAL',
    outcome:'DIRECT',reviewer:'合成',reason:'静音反例',seconds:1,rubricVersion:1,playback:'UNKNOWN',
    ratings:Object.fromEntries(['intent','subject','coverage','conditions','context','grounding','clarification','correction'].map(k=>[k,'YES']))}}
  await post('inspections/review',body,400)
  await post('inspections/review',{...body,value:{...body.value,outcome:'NO_AUDIO',playback:'NONE',usefulMs:10}},400)
  await field('reviewer').fill('隔离样本')
  await field('outcome').selectOption('NO_AUDIO')
  await field('playback').selectOption('NONE')
  await save()
  assert.equal((await state(row.b.id)).opinions[0].value.outcome,'NO_AUDIO')
  await action('list').click()
  const result=await env.exportList()
  assert.deepEqual([result.totals.turns,result.totals.explicit,result.totals.cut,result.totals.none],[2,2,1,1])
  assert.deepEqual(result.lists.both.numbers,[1])
  assert.deepEqual(result.lists.complete.numbers,[])
  check()
 }finally{await env.close()}
 let injected=0
 for(const missing of ['assistant','all']){
  const partial=await workspace(job,{modify:async(route,path)=>{
   if(path==='api/jobs/'+job.id&&route.request().url().includes('inspection=current')){
    const result=await route.fetch(),j=await result.json()
    j.rows[0].b.assistant=null
    if(missing==='all')j.rows[0].b.caller=j.rows[0].b.mixed=null
    injected++
    return route.fulfill({json:j})
   }
   if(path==='api/inspections/read'){
    const result=await route.fetch(),list=await result.json()
    Object.assign(list.find(x=>x.run===row.b.id)||{},{scan:null,eligible:false,note:'缺少原始音轨'})
    return route.fulfill({json:list})
   }
   return route.continue()
  }})
  try{
   await partial.nav();await partial.open(1)
   await partial.action('side:b').click()
   if(missing==='all')assert.match(await partial.q('.pr-sound').innerText(),/未取得可用音轨/)
   else{
    assert.deepEqual(await partial.q('#pairLane option').evaluateAll(xs=>xs.map(x=>x.value)),['mixed','caller'])
    await partial.action('play:caller').click()
    await partial.p.waitForFunction(()=>document.querySelector('#pairAudio').currentTime>0)
    assert.equal((await partial.q('#pairAudio').getAttribute('src')).split('/').at(-1),row.b.caller)
   }
   assert.equal(await partial.q('#pairOpinion').count(),0)
   await partial.action('side:a').click()
   await partial.action('play:round').click()
   await partial.p.waitForFunction(()=>document.querySelector('#pairAudio').currentTime>0)
   await partial.action('list').click()
   const data=await partial.exportList()
   assert.deepEqual(data.lists.blocked.numbers,[1])
   assert.deepEqual(data.lists.both.numbers,[])
   assert.equal(injected,missing==='all'?2:1)
   partial.check()
  }finally{await partial.close()}
 }
 let outage=0
 const fail=await workspace(job,{modify:(route,path)=>{
  if(path==='api/audio/'+row.a.mixed&&outage===0){
   outage++;return route.fulfill({status:503,body:''})
  }
  return route.continue()
 }})
 try{
  await fail.nav();await fail.open(1)
  await fail.q('[data-audio-error]:visible').waitFor()
  await fail.action('play:retry').click()
  await fail.p.waitForFunction(()=>document.querySelector('#pairAudio').readyState>0)
  await fail.action('play:round').click()
  await fail.p.waitForFunction(()=>document.querySelector('#pairAudio').currentTime>0)
  assert.equal(await fail.q('[data-audio-error]:visible').count(),0)
  fail.check()
 }finally{await fail.close()}
 console.log(JSON.stringify({test:'pairAudio',job:job.id,gap,silence:true,invalidMarks:2,missing:injected,missingCases:['assistant','all'],cut:1,none:1,bothComplete:0,mediaRetry:outage}))
}
run().catch(e=>{console.error(e);process.exitCode=1})
