const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {createServer}=require('node:http')
const tone=require('../support/tone.cjs')

async function verify(){
 const {post,get,seed,packet,register,complete,url}=await import('../support/instance.mjs')
 const {trackForm,timingPoint}=await import('../support/label-fixture.mjs')
 const id=(await post('labels/tracks',trackForm('异常来源 '+seed))).ids[0]
 const base='labels/'+id
 const action={version:1,index:0,item:{...timingPoint,tail:'complete',notes:'内部复听意见'},action:'REPLY'}
 await post(base,action)
 const request={version:2,index:0,fromMs:0,toMs:500,title:'退步定位 '+seed,expected:'答案甲',instruction:''}
 const draft=await post(base+'/cases/preview',request)
 const sample=(await post(base+'/cases',{request,signature:draft.signature})).sample
 const audio=tone()
 const leaks=[]
 const mock=createServer((req,res)=>{
  const chunks=[]
  req.on('data',body=>chunks.push(body))
  req.on('end',()=>{
   const body=Buffer.concat(chunks).toString()
   if(body.includes('内部复听意见')||body.includes('答案甲')&&!req.url.endsWith('/tts')||
     body.includes('labelEvent')||body.includes('"expected"'))leaks.push(req.url)
   if(req.url.endsWith('/tts')){res.setHeader('Content-Type','audio/wav');res.end(audio);return}
   res.setHeader('Content-Type','application/json')
   res.end(JSON.stringify({text:req.url.endsWith('/asr')?(req.url.startsWith('/a/')?'客户问题':'客户疑问'):req.url.startsWith('/a/')?'答案甲':'答案乙'}))
  })
 })
 await new Promise(ok=>mock.listen(0,'127.0.0.1',ok))
 let job
 try{
  const version=async key=>{
   const addr='http://127.0.0.1:'+mock.address().port+'/'+key
   return register('CASCADE','版本'+key,{asr:addr+'/asr',answer:addr+'/answer',tts:addr+'/tts'})
  }
  const a=await version('a'),b=await version('b')
  const plan=await packet({title:'定位 '+seed,targets:[a.id,b.id],samples:[sample.id],mode:'DIRECT',repeats:1})
  job=await complete((await post('jobs',plan,202)).jobId)
  await post(base,{...action,version:2,item:{...action.item,text:'客户问题',status:'transcribed'}})
  const req={...request,purpose:'text',expected:'',version:3}
  const screen=await post(base+'/cases/preview',req)
  const asr=(await post(base+'/cases',{request:req,signature:screen.signature})).sample
  const trans=await packet({title:'识别准确度 '+seed,targets:[a.id,b.id],samples:[asr.id],mode:'DIRECT',repeats:1})
  const result=await complete((await post('jobs',trans,202)).jobId)
  assert.equal(result.rows[0].a.result.verdict,'PASS')
  assert.equal(result.rows[0].b.result.verdict,'WRONG')
  assert.ok(result.rows[0].b.result.events.some(e=>e.type==='label.recognition'&&e.text.includes('50.0%')))
  const lines=['A','B'].map(slot=>({job:result.id,slot}))
  const content=await post('compare',{lines,gate:null})
  const timing=await post('compare',{lines,gate:{...content.gate,assessment:'TIMING'}})
  assert.equal(timing.columns[1].unknown,1);assert.equal(timing.columns[1].good,0)
 }finally{mock.closeAllConnections();mock.close()}
 const run=job.rows[0].b
 assert.equal(job.rows[0].a.result.verdict,'PASS')
 assert.equal(run.result.verdict,'WRONG')
 assert.deepEqual(leaks,[])
 const lines=['A','B'].map(slot=>({job:job.id,slot}))
 const trend=await post('trends/series',{title:'异常 '+seed,request:{lines,axis:'TIME',commonOnly:false,suite:'',baseline:null}})
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 const errors=[]
 page.setDefaultTimeout(8500)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),new URL(r.url()).pathname])})
 const q=s=>page.locator(s)
 const btn=name=>page.getByRole('button',{name,exact:true})
 const field=name=>q('#labelCreation [name='+name+']')
 const go=async path=>page.goto(url+'#'+path)
 try{
  await go('trends/series/'+trend.id)
  await q('#trChart').waitFor()
  await q('#trFilter').selectOption('首次退步')
  const shortcut=page.getByRole('link',{name:'标注复测',exact:true})
  await shortcut.click()
  await q('#labelCreation').waitFor()
  await page.waitForFunction(id=>document.querySelector('#labelCreation [name=run]')?.value===id,run.id)
  await field('name').fill('退步补标 '+seed)
  await field('engine').selectOption('manual')
  await field('assignee').fill('复核')
  await field('rights').fill('仅评测')
  assert.ok(await field('split').isDisabled())
  await btn('创建并开始标注').click()
  await btn('听原位置').waitFor()
  const doc=(await get('labels/'+page.url().split('#labels/')[1])).data
  assert.equal(doc.sourceCall.run,run.id)
  assert.equal(doc.sourceCall.atMs,500)
  assert.equal(doc.track,run.caller);assert.equal(doc.other,run.assistant)
  assert.equal(doc.items.length,0)
  await btn('听原位置').click()
  await q('#clipStatus').filter({hasText:/客户|播放结束/}).waitFor()
  await page.getByRole('link',{name:'回查原通话'}).click()
  await btn('按播放位置标注').waitFor()
  await q('main .playbar audio').evaluate(a=>{a.currentTime=.85})
  await btn('按播放位置标注').click()
  await q('#labelCreation').waitFor()
  await q('#sourceArea').getByText(/850 ms/).waitFor()
  await page.keyboard.press('Escape')
  assert.deepEqual((await get('jobs/'+job.id)).rows[0].b.result,run.result)
  assert.deepEqual(errors,[])
  console.log('通过：两个本机受控版本实际产生首次退步，趋势直达标注，原事件 500 ms 及双轨正确，回查通话可改从 850 ms 定位，识别题错 2/4 字、时序不可判，旧报告未变。')
 }catch(e){
  console.error('页面',page.url().split('#').at(-1)?.split('/')[0],await q('#toast').textContent(),await q('#error').textContent({timeout:350}).catch(()=>''),errors)
  throw e
 }finally{await browser.close()}
}
verify().catch(e=>{console.error(e);process.exitCode=1})
