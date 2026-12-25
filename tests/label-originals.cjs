const assert=require('node:assert/strict')
const {chromium}=require('playwright')

async function run(){
 const {get,post,url,seed}=await import('./support/instance.mjs')
 const {trackForm}=await import('./support/label-fixture.mjs')
 const path='labels/materials/voices?seed='
 assert.equal((await fetch(url+'api/'+path+'!')).status,400)
 const id=(await post('labels/tracks',trackForm('选原声 '+seed))).ids[0]
 const {track}= (await get('labels/'+id)).data
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  p.setDefaultTimeout(8000)
  const api=url+'api/',q=s=>p.locator(s),errors=[],seeds=[],previews=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status())})
  // 没有公开录音的 CI 使用合成音轨和只读清单，禁止提交模拟选项。
  const rows=Array.from({length:20},(_,i)=>({
   id:'test-'+i,number:String(100+i),track,duration:1800,suite:i<16?'easyturn':'humdial',
   family:i<16?'complete':i<19?'wait':'shift'
  }))
  let recorded=[]
  await p.route(api+'bootstrap*',async route=>{
   const response=await route.fetch()
   await route.fulfill({response,json:{...await response.json(),originalRecordings:true}})
  })
  await p.route(api+'labels/materials/voices*',async route=>{
   seeds.push(new URL(route.request().url()).searchParams.get('seed'))
   const choices=rows.filter(r=>!recorded.includes(r.id)),counts={}
   for(const r of choices)counts[r.family]=(counts[r.family]||0)+1
   if(counts.complete)counts.complete+=2
   await route.fulfill({json:{counts,choices}})
  })
  await p.route(api+'labels/materials/preview',async route=>{
   const ids=route.request().postDataJSON()
   previews.push(ids)
   await route.fulfill({json:{count:ids.length,rows:ids.map(id=>({clip:{...rows.find(r=>r.id===id),index:0}}))}})
  })
  await p.route(api+'labels/materials',async route=>{errors.push('不可写入模拟选题');await route.abort()})
  await p.goto(url+'#labels')
  await q('main a[href="#labels/originals"]').click()
  await q('#voicePicker').waitFor()
  assert.equal(await q('#voiceScenes button:disabled').count(),3)
  assert.equal(await q('#voiceList input:checked').count(),0)
  assert.ok(await q('#confirmVoices').isDisabled())
  await q('#otherPicks').click()
  await p.waitForFunction(seed=>history.state.voicePicker.seed!==seed,seeds[0])
  assert.notEqual(seeds[0],seeds[1])
  await q('#perScene').selectOption('4')
  assert.match(await q('#evenPick').innerText(),/8 份/)
  await q('#evenPick').focus()
  await p.keyboard.press('Enter')
  assert.match(await q('#voiceCount').innerText(),/8 份 · 3 类/)
  assert.ok(await q('#otherPicks').isDisabled())
  await q('#voiceScenes button[value=wait]').click()
  assert.ok(await q('#pickScene').isChecked())
  await q('#voiceList input').last().uncheck()
  assert.ok(await q('#pickScene').evaluate(e=>e.indeterminate))
  await q('#voiceList button').nth(1).click()
  await p.waitForFunction(()=>document.querySelector('#voicePlayer audio')?.currentTime>0)
  await q('#confirmVoices').click()
  await q('#materialLabelForm').waitFor()
  assert.deepEqual(previews,[[0,1,2,3,16,17,19].map(i=>'test-'+i)])
  assert.match(await q('#materialLabelForm').innerText(),/可新建 7 份/)
  await p.keyboard.press('Escape')
  // 另一个页面已完成其中两份。恢复时只保留当前尚未建档的选择。
  recorded=['test-16','test-17','test-18']
  await p.reload()
  await q('#voicePicker').waitFor()
  assert.equal(seeds[1],seeds[2])
  assert.match(await q('#voiceCount').innerText(),/5 份 · 2 类/)
  assert.equal(await q('#voiceList input:checked').count(),4)
  assert.ok(await q('#voiceScenes button[value=wait]').isDisabled())
  await q('#clearVoices').click()
  assert.ok(await q('#confirmVoices').isDisabled())
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  recorded=rows.map(r=>r.id)
  await p.reload()
  await p.getByText('没有待建档的原声').waitFor()
  assert.equal(await q('#voicePicker').count(),0)
  assert.deepEqual(errors,[])
  console.log('通过按场景选原声、试听、键盘、只读预览、换组、恢复时排除已建档音轨与空清单')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
