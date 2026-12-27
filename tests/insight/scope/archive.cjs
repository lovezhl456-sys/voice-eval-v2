// 同名快照、不同列和基线、跨页检索。只能在 instance.mjs 限定的合成实例上运行。
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {readFile}=require('node:fs/promises')
async function run(){
 const {url,seed,get,post,sample,register,packet,complete}=await import('../../support/instance.mjs')
 const targets=await Promise.all(['A','B','C'].map(k=>register('ECHO','合成验证 '+k)))
 const input={mode:'DIRECT',targets:targets.map(x=>x.id),samples:[(await sample()).id],repeats:2}
 const jobs=[]
 for(const i of [1,2,3]){
  const {jobId}=await post('jobs',await packet({...input,title:'同名证据 '+seed+' '+i}),202)
  assert.equal((await complete(jobId)).finished,6)
  jobs.push(jobId)
 }
 const [one,two,job]=jobs
 const path='inspections/snapshot'
 const list=(scope,offset=0)=>get(path+'s?'+new URLSearchParams({...scope,offset}))
 const snapshots=[]
 for(const [candidate,baseline] of [['B',one],['C',one],['C',two]]){
  const scope={job,candidate,baseline,slot:'A'}
  const snapshot=await post(path+'/preview',scope)
  assert.equal(snapshot.current.count.independent,1)
  assert.equal(snapshot.current.count.done,2)
  const request={scope,revision:snapshot.revision,title:'同名证据'}
  const {id}=await post(path,request)
  snapshots.push({id,request,snapshot})
  assert.deepEqual(await get(path+'/'+id),snapshot)
  for(const next of [{baseline:baseline===one?two:one},{candidate:candidate==='B'?'C':'B'},{slot:candidate}])
   await post(path,{...request,scope:{...scope,...next}},409)
 }
 // 通常只测三份；完整发布验收额外跨过旧版的 100 条截断点。
 const deep=process.env.INSPECTION_PAGES==='1'
 if(deep){
  for(let i=0;i<100;i++)await post(path,snapshots[2].request)
  const pageOne=await list({job})
  assert.equal(pageOne.length,100)
  assert.ok(pageOne.every((r,i)=>i===0||pageOne[i-1].savedAt>=r.savedAt))
  assert.equal((await list({job},100)).length,3)
  assert.equal((await list(snapshots[2].request.scope,100)).length,1)
 }
 for(const r of snapshots){
  const rows=await list(r.request.scope)
  const expected=r.request.scope
  assert.ok(rows.length&&rows.every(x=>x.job===job&&x.candidate===expected.candidate&&x.slot==='A'&&
   x.baseline===expected.baseline&&x.versionA&&x.versionCandidate&&x.priorA&&x.priorCandidate))
  if(!deep||r!==snapshots[2])assert.deepEqual(rows.map(x=>x.id),[r.id])
 }
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  p.setDefaultTimeout(8000)
  const q=s=>p.locator(s),ix=k=>q('[data-ix="'+k+'"]')
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(url+'#insight/'+job+'/B?tab=verify&base='+one)
  await ix('saved').press('Enter')
  await ix('archive:'+snapshots[0].id).waitFor()
  assert.equal(await q('.ix-saved').count(),1)
  await ix('history').click()
  if(deep){
   await ix('history:100').waitFor()
   await post(path,snapshots[2].request)
   await ix('history:100').click()
   await ix('history:0').waitFor()
   assert.equal(await q('.ix-saved').count(),3)
  }
  await ix('archive:'+snapshots[1].id).click()
  await q('#ixApplicability[data-state=CURRENT]').waitFor()
  assert.match(await q('dialog').innerText(),/与当前选择不同/)
  const [file]=await Promise.all([p.waitForEvent('download'),q('#ixExportProof').click()])
  assert.deepEqual(JSON.parse(await readFile(await file.path(),'utf8')),snapshots[1].snapshot)
  await file.delete()
  assert.deepEqual(errors,[])
  console.log('PASS',JSON.stringify({job,rows:deep?103:3,concurrentInsert:deep,slot:'A',pages:deep?2:1,scopes:snapshots.map(s=>s.request.scope),matched:snapshots[0].id,guarded:9}))
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
