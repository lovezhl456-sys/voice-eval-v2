const assert=require('node:assert/strict')
const net=require('node:net')
const {createInterface}=require('node:readline')
const {chromium}=require('playwright')

// 用独立适配端验证识别终稿、参考隔离和界面。回声系统不产生终稿，不能计为命中。
async function check(){
 const {get,post,url,seed,register,packet,complete}=await import('./support/instance.mjs')
 const {trackForm,timingPoint}=await import('./support/label-fixture.mjs')
 const label=seed+' 终稿核对',id=(await post('labels/tracks',trackForm(label))).ids[0],path='labels/'+id
 const item={...timingPoint,status:'transcribed',text:'订单五'}
 await post(path,{version:1,index:0,item,reviewBy:'assisted'})
 const request={version:2,index:0,fromMs:0,toMs:500,title:label,expected:'',instruction:'',purpose:'text'}
 const preview=await post(path+'/cases/preview',request)
 const sample=(await post(path+'/cases',{request,signature:preview.signature})).sample
 assert.equal(sample.spec.expected,'')
 let calls=0,frames=0
 const tcp=net.createServer(socket=>{
  const send=o=>socket.write(JSON.stringify(o)+'\n')
  const lines=createInterface({input:socket,crlfDelay:Infinity})
  socket.on('error',()=>lines.close())
  lines.on('line',line=>{
   const msg=JSON.parse(line)
   assert.ok(!line.includes(item.text))
   if(msg.type==='open'){
    assert.equal(msg.instruction,'')
    assert.equal(msg.protocol,'voice-eval/1')
    calls++
    send({type:'ready',version:msg.version,protocol:msg.protocol})
   }else if(msg.type==='input.audio'){
    assert.equal(msg.index,frames++)
    if(frames===26){
     send({type:'asr.partial',text:'中间结果'})
     send({type:'asr.final',text:'订单５'})
    }
   }
  })
 })
 await new Promise((ok,reject)=>tcp.once('error',reject).listen(0,'127.0.0.1',ok))
 let job
 try{
  const a=await register('STREAM',seed+'-asr',{model:'native',answer:'tcp://127.0.0.1:'+tcp.address().port})
  const b=await register('ECHO',seed+'-blank')
  const plan=await packet({title:label,mode:'DIRECT',targets:[a.id,b.id],samples:[sample.id],repeats:1})
  const key=await post('jobs',plan,202)
  job=await complete(key.jobId)
 }finally{tcp.close()}
 assert.equal(calls,1);assert.ok(frames>26)
 const {a,b,change}=job.rows[0]
 assert.equal(a.result.verdict,'WRONG')
 assert.equal(b.result.verdict,'REVIEW')
 assert.equal(change,'UNKNOWN')
 assert.equal(a.result.heard,'订单５')
 assert.equal(b.result.matched,null)
 await post(path,{version:2,index:0,item:{...item,text:'新参考'},reviewBy:'reference'})
 const endpoint='labels/recognition/review'
 await post(endpoint,[a.id,a.id],400)
 await post(endpoint,['unknown'],400)
 await post(endpoint,[],400)
 const [left,right]=await post(endpoint,[a.id,b.id])
 assert.equal(left.version,2);assert.equal(left.reference,'订单五')
 assert.equal(left.source,'assisted');assert.equal(right.source,'assisted')
 assert.equal(left.notation,true)
 assert.deepEqual(left.score,{edits:1,length:3})
 assert.equal(right.score,null)
 const lines=['A','B'].map(slot=>({job:job.id,slot}))
 const comparison=await post('compare',{lines,suite:''})
 assert.equal(comparison.commonTurns,0)
 for(const [i,c] of comparison.columns.entries()){
  assert.equal(c.timingPlanned,0)
  assert.equal(c.asrPlanned,1)
  assert.equal(c.asrScored,1-i)
  assert.equal(c.asrChars,i?0:3)
  assert.equal(c.asrEdits,i?0:1)
  assert.equal(c.commonAsr,0)
  assert.equal(c.commonChars,0)
  assert.ok(!c.pending.includes('无共同有效话轮'))
 }
 assert.ok(comparison.columns[1].pending.includes('缺少可核对的识别终稿'))
 assert.doesNotMatch(JSON.stringify(comparison),/订单五|订单５|新参考/)
 const trend=await post('trends',{axis:'VERSION',lines,baseline:lines[0],commonOnly:false,suite:''})
 assert.equal(trend.segments[0].points.length,2)
 assert.ok(trend.segments[0].points.every(c=>!c.metrics.commonChars&&c.metrics.timingPlanned===0))
 assert.ok(!(await get('timing/batches')).some(x=>x.id===job.id))
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  const q=s=>p.locator(s),act=k=>q('[data-act="'+k+'"]'),errors=[]
  p.setDefaultTimeout(8000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status())})
  await p.goto(url+'#report/'+job.id)
  await q('#asrStats').waitFor()
  assert.match(await q('#asrStats').innerText(),/33.3%/)
  assert.match(await q('#asrStats').innerText(),/AI 辅助复核 1 段/)
  assert.equal(await q('.asrSpeed').count(),0)
  assert.equal(await act('filter:sameMiss').count(),0)
  assert.doesNotMatch(await q('main').innerText(),/时序复核|首声 P95/)
  await act('filter:unscored').click()
  await act('listen:0').click()
  assert.equal(await q('.asrPair').count(),2)
  assert.match(await q('.asrPair').last().innerText(),/缺少可核对的终稿/)
  assert.match(await q('.asrPair').first().innerText(),/仅数字写法不同/)
  await p.waitForFunction(()=>document.querySelector('.asrInput audio')?.duration===.5)
  await q('.asrPair a').first().click()
  await q('#labelEdit').waitFor()
  assert.ok(p.url().endsWith(id+'/2~0'))
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
 console.log('通过：识别终稿、数字提醒、缺失终稿、原始参考及复听选区、旧版回查与时序分离')
}
check().catch(e=>{console.error(e);process.exitCode=1})
