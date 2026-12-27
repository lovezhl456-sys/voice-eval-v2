// 仅使用隔离实例的合成音轨，实际写入意见、修订要点并重读冻结记录。
const assert=require('node:assert/strict')
const {readFile}=require('node:fs/promises')
const tone=require('../../support/tone.cjs')
const {chromium}=require('playwright')
async function run(){
 const {url,seed,get,post,sample,register,packet,complete}=await import('../../support/instance.mjs')
 const voice=await register('ECHO','需答轮计数')
 const items=await Promise.all([.14,.15,.16,.17].map(n=>sample(tone(n))))
 const wait=new FormData()
 wait.set('title','等待 '+seed);wait.set('mode','HOLD')
 wait.append('files',new Blob([tone(.18)]),'wait.wav')
 items.push(await post('samples',wait))
 const spec={mode:'DIRECT',samples:items.map(x=>x.id),targets:[voice.id],repeats:1,title:'意见与判定 '+seed}
 const {jobId:job}=await post('jobs',await packet(spec),202)
 const raw=await complete(job)
 assert.equal(raw.finished,5)
 const states=await post('inspections/read',{ids:raw.rows.map(x=>x.a.id),measure:true,detail:false})
 assert.deepEqual(states.map(x=>x.scan.turns[0].needsAnswer),[true,true,true,true,false])
 const pin=({run,stamp})=>({run,stamp,turn:1,version:0})
 const mark=async(i,outcome,version=0)=>{
  const ratings=Object.fromEntries(['intent','subject','conditions','coverage','grounding','context','clarification','correction'].map(k=>[k,outcome==='UNKNOWN'?'UNKNOWN':'YES']))
  if(outcome==='OFF_TOPIC')ratings.subject='NO'
  const value={outcome,reviewer:'合成复核员',reason:'核对分母',seconds:11,ratings,rubricVersion:0,sampleGroup:'MANUAL',
   playback:'UNKNOWN',usefulMs:null,keyMs:null}
  assert.equal(await post('inspections/review',{...pin(states[i]),version,source:'',judge:'',value}),version+1)
 }
 await mark(0,'DIRECT');await mark(1,'OFF_TOPIC');await mark(2,'UNKNOWN')
 const scope={job,candidate:'B',slot:'A',baseline:''}
 const preview=()=>post('inspections/snapshot/preview',scope)
 const first=await preview()
 const count=({current:{count:c}})=>[c.measured,c.expected,c.annotated,c.reviewed,c.correct,c.expected-c.reviewed]
 assert.deepEqual(count(first),[5,4,3,2,1,2])
 const save={scope,revision:first.revision,title:'同名记录'}
 const saved=await post('inspections/snapshot',save)
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 page.setDefaultTimeout(8000)
 const q=s=>page.locator(s),ix=k=>q('[data-ix="'+k+'"]'),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 try{
  await page.goto(url+'#insight/'+job+'/B?tab=verify')
  for(const [key,expected]of [['checked',[1,2,3]],['judged',[1,2]],['accepted',[1]],['uncertain',[3,4]]]){
   await ix('metric:'+key+'A').press('Enter')
   const [file]=await Promise.all([page.waitForEvent('download'),ix('proof').click()])
   const result=JSON.parse(await readFile(await file.path(),'utf8'))
   await file.delete()
   assert.equal(result.metric.denominator,4)
   assert.equal(result.metric.excluded,1)
   assert.deepEqual(result.rows.map(x=>x.calls[0].number),expected)
   assert.ok(result.rows.every(x=>x.turn===1&&x.calls[0].run===states[x.calls[0].number-1].run))
   await ix('tab:verify').click()
  }
  await ix('freeze').click()
  await q('#ixSaveProof').waitFor()
  const rubric={intent:'改变任务要求',subject:'本轮对象',conditions:'',withdrawn:'',key:'确认',allowClarify:false}
  await post('inspections/rubric',{...pin(states[0]),rubric})
  const [res]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/inspections/snapshot')),q('#ixSaveProof button').click()])
  assert.equal(res.status(),409)
  await q('#ixSaveProof [data-ix=refresh]').waitFor()
  await page.keyboard.press('Escape')
  await ix('saved').click()
  await ix('archive:'+saved.id).click()
  await q('#ixApplicability[data-state=STALE]').waitFor()
  assert.match(await q('#ixApplicability').textContent(),/要点/)
  assert.deepEqual(await get('inspections/snapshot/'+saved.id),first)
  const second=await preview()
  assert.deepEqual(count(second),[5,4,2,1,0,3])
  await mark(1,'UNKNOWN',1)
  await post('inspections/snapshot',{...save,revision:second.revision},409)
  const third=await preview()
  assert.deepEqual(count(third),[5,4,2,0,0,4])
  assert.equal((await get('inspections/snapshots?job='+job)).length,1)
  assert.deepEqual(await get('inspections/snapshot/'+saved.id),first)
  assert.deepEqual(errors,[])
  console.log('PASS',JSON.stringify({job,saved:saved.id,order:['measured','required','opinions','judged','effective','pending'],
    before:count(first),rubric:count(second),opinion:count(third),stale:res.status(),archived:first.revision}))
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
