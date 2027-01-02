const assert=require('node:assert/strict')
const {browser}=require('./browser-tools.cjs')
const {saveScene}=require('./scene-tools.cjs')
const width=Number(process.env.MEDIA_TEST_WIDTH||1920)
const theme=process.env.MEDIA_TEST_THEME||'dark'
const height=width===1366?768:1080

async function visit(ui){
 const {p,url,q,ready,press,click,fill,key,action,act,snap,file,artifact}=ui
 const {get,seed}=await import('../support/instance.mjs')
 const {source,add,run,finish,detail}=await import('./fixtures.mjs')
 const ids=[]
 const info=await get('media/info')
 let batch
 if(process.env.MEDIA_ORIGINAL)batch=await get('media/jobs/'+process.env.MEDIA_ORIGINAL)
 else{
  for(const [n,type] of ['STREAM','FISH','FISH'].entries()){
   const s=source(type,34)
   if(n===2){s.events[1].signal[0].samples=601;s.events[2].signal[0].level=-2111}
   ids.push((await add(s,'回环 '+type+' '+seed+' · '+(n+1))).id)
  }
  batch=await run(ids,{mode:'LOOP',repeats:2})
 }
 assert.deepEqual([batch.job.state,batch.executions,batch.inputs],['COMPLETED',6,3])
 const records=[]
 await p.goto(url+'#report/mr-'+batch.job.id+'/all')
 const choose='a[href$="/all?vs=C"]'
 await click(choose)
 await p.waitForFunction(()=>location.hash.endsWith('?vs=C')&&document.querySelectorAll('.mr tbody tr').length===2)
 const last=batch.rows[5]
 const row='tr[data-row-key="'+last.id+'"] '
 const entry=row+'a[href^="#validation/media/run~"]'
 await snap('10-原报告C列第2遍',entry)
 assert.equal(await p.locator('.mr tbody tr').count(),2)
 await press(entry)
 await ready('[data-plot]')
 assert.match(await q('.mr-body').innerText(),/C 列 · 第 2 遍/)
 await click('.voiceReturn')
 await ready(entry)
 await p.waitForFunction(()=>document.querySelector('main').getAttribute('aria-busy')==='false')
 assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute('href')),await q(entry).getAttribute('href'))
 await click(row+'a[href^="#trace/mr-"]')
 await ready('#mrSingle')
 await ready('[data-plot]')
 await q('[data-seek]').press('ArrowRight')
 await snap('11-原始时间轴','[data-frame]')
 await press('.voiceReturn')
 await ready(entry)
 await click(entry)
 await ready('[data-plot]')
 await q('[name=delivery]').selectOption(batch.rows[1].id)
 await p.waitForURL('**/*run~'+batch.rows[1].id+'*')
 await p.waitForFunction(label=>document.querySelector('.mr-heading p')?.textContent.includes(label),batch.rows[1].id.slice(0,10))
 await ready('[data-plot]')
 assert.match(await q('.mr-heading p').innerText(),/B 列 · 第 1 遍/)
 const resultNames=[]
 for(const r of [batch.rows[0],last]){
  const line='[data-row-key="'+r.id+'"] a[href^="#validation/media/run~"]'
  await p.goto(url+'#report/mr-'+batch.job.id+'/all?vs='+r.column)
  await click(line)
  await ready(action('derive'))
  await q('.mr-result summary').click()
  await snap('12-接收依据-'+r.protocol,'.mr-facts')
  const pre=await detail(r.id)
  assert.equal(pre.transport.received,34)
  assert.equal(pre.transport.terminal,true)
  if(r.protocol==='FISH'){
   assert.equal(pre.transport.acknowledged,true)
   assert.ok(pre.received[1].fragments>1)
  }
  const [receipt]=await Promise.all([p.waitForResponse(x=>x.url().endsWith('api/media/derive')),key('derive')])
  const derived=await receipt.json()
  assert.equal(derived.origin,r.id)
  await ready(action('start'))
  const input=JSON.parse(await file('实到-'+r.protocol+'.json',()=>act('file:'+derived.id)))
  assert.deepEqual(input.scene.events.map(e=>[e.frame,e.phase]),pre.received.map(e=>[e.frame,e.phase]))
  const [launch]=await Promise.all([p.waitForResponse(x=>x.url().endsWith('api/media/jobs')&&x.request().method()==='POST'),key('start')])
  const result=await finish((await launch.json()).id)
  const next=result.rows[0]
  const after=await detail(next.id)
  assert.deepEqual(after.snapshot,pre.snapshot)
  assert.equal(after.summary.pcmHash,pre.summary.pcmHash)
  assert.equal(after.summary.stepHash,pre.summary.stepHash)
  assert.deepEqual(after.received.map(x=>x.frame),pre.received.map(x=>x.frame))
  await click('a[href^="#validation/media/run~'+next.id+'"]')
  await ready('[data-plot]')
  await key('nextFrame')
  await act('play:0')
  await p.waitForFunction(()=>document.querySelector('.mr-player audio').currentTime>0)
  await snap('13-实到重放-'+r.protocol,'.mr-stage')
  const download=JSON.parse(await file('单通诊断-'+r.protocol+'.json',()=>act('json')))
  assert.deepEqual(download.sides[0].summary,after.summary)
  resultNames.push(next.id)
  records.push({source:r,pre,derived,next,after})
 }
 await click('.mr-tabs a[href="#validation/media/library"]')
 await ready('.mr-templates')
 await q('[name=protocol]').selectOption('QUEUE')
 await fill('[name=revision]',493018)
 await press('.mr-filters button.primary')
 await p.getByText('没有符合条件的场景',{exact:true}).waitFor()
 await snap('14-空结果','.mr .empty')
 await click('.mr .empty a[href="#validation/media/library"]')
 await ready('a[href="#validation/media/template~cancel"]')
 await click('a[href="#validation/media/template~cancel"]')
 await ready('#mrEditor')
 await fill('[name=title]','撤回变体 '+seed)
 await q('[data-index="3"] [name=phase]').selectOption('IN_FLIGHT')
 await act('add:faults')
 await q('[data-index="0"][data-type=faults] [name=effect]').selectOption('SILENCE')
 await snap('15-同帧编辑','#mrEvents')
 await saveScene(ui)
 await click('.mr-tabs a[href="#validation/media/library"]')
 await q('[name=effect]').selectOption('SILENCE')
 await q('[name=protocol]').selectOption('STREAM')
 await fill('[name=revision]',1)
 await q('[name=outcome]').selectOption('NONE')
 const filtered=p.waitForResponse(r=>r.url().includes('api/media/library?')&&r.url().includes('outcome=NONE'))
 await click('.mr-filters button.primary')
 await (await filtered).finished()
 await p.waitForFunction(()=>document.querySelector('main').getAttribute('aria-busy')==='false')
 await p.waitForURL('**/*outcome=NONE')
 await ready('.mr tbody tr')
 await p.waitForFunction(t=>document.querySelector('.mr tbody tr')?.textContent.includes(t),'撤回变体 '+seed)
 await snap('16-多条件筛选','.mr .table-wrap')
 await artifact('实到与离线.json',{info,job:batch.job,records})
 console.log('PASS 真实采集从原报告提取、原位返回、重放及过滤',batch.job.id,width,theme,resultNames)
}
browser(visit,width,height,theme).catch(error=>{console.error(error);process.exitCode=1})
