const assert=require('node:assert/strict')
const {chromium}=require('playwright')

async function verify(){
 const {get,post,url,seed}=await import('./support/instance.mjs')
 const {trackForm,timingPoint}=await import('./support/label-fixture.mjs')
 const title=seed+' 连续校对'
 async function create(train){
  const data=trackForm(title+(train?' 训练':' 评测'),{train})
  const id=(await post('labels/tracks',data)).ids[0]
  await post('labels/'+id,{version:1,index:0,item:{...timingPoint,text:'不要重复'},action:'WAIT',untilMs:1300,reviewBy:'reference'})
  await post('labels/'+id,{version:2,index:1,item:{...timingPoint,startMs:1300,endMs:1800,status:'pending',text:'三点见'}})
  return id
 }
 const test=await create(false),train=await create(true)
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 try{
  const page=await browser.newPage({viewport:{width:1366,height:768}})
  page.setDefaultTimeout(7500)
  const errors=[],prompts=[],q=s=>page.locator(s),act=k=>q('[data-act="'+k+'"]')
  page.on('dialog',async d=>{prompts.push(d.message());await d.dismiss()})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400)errors.push([new URL(r.url()).pathname,r.status()])})
  // CI 无可选模型。只补充候选展示所需的对照文字，保存、并发、用途和生成用例均走实际后端。
  const api=url+'api/labels'
  await page.route(s=>[api,api+'/'+test,api+'/'+train].includes(s.href),async route=>{
   if(route.request().method()!=='GET')return route.continue()
   const response=await route.fetch(),json=await response.json()
   if(Array.isArray(json)){
    for(const row of json)if([test,train].includes(row.id))row.differences=5-row.version
   }else{
    for(const [i,item]of json.data.items.entries()){
     if(item.reviews?.text)continue
     item.textCheck='different';item.alternative=i?'四点见':'要重复'
     if(i)item.textFromMs=1100
    }
   }
   await route.fulfill({response,json})
  })
  const open=async id=>{
   await page.goto(url+'#labels')
   await q('#labelQuery').fill(title)
   await q('[data-slice=differences]').click()
   await act('clearLabels').evaluate(b=>{if(!b.disabled)b.click()})
   await q('[data-record="'+id+'"]').check()
   await act('proofSelected').click()
   await q('#proofForm').waitFor()
  }
  const field=q('#confirmedText')
  await open(test)
  assert.equal(await field.inputValue(),'不要重复')
  assert.equal(await q('#proofPair mark').first().textContent(),'不')
  await page.keyboard.press('Alt+Digit2')
  assert.equal(await field.inputValue(),'要重复')
  await page.keyboard.press('Alt+Digit1')
  await field.fill('未保存的输入')
  await act('proofOther').click()
  await q('#proofItem').selectOption('1')
  await act('guideSummary').click()
  await page.keyboard.press('Alt+ArrowDown')
  await q('a[href="#labels"]').last().click()
  await page.waitForFunction(()=>location.hash==='#labels/guide')
  assert.equal(await field.inputValue(),'未保存的输入')
  assert.equal(prompts.length,5)
  assert.equal((await get('labels/'+test)).data.version,3)
  await field.fill('不要重复')
  await page.keyboard.press('Control+Enter')
  await q('#proofItem option:only-child').filter({hasText:'片段 2'}).waitFor({state:'attached'})
  const initial=(await get('labels/'+test)).data
  assert.equal(initial.version,4)
  assert.deepEqual(initial.items[0].reviews,{timing:true,text:true,complete:false})
  assert.deepEqual(initial.items[0].reviewSources,{timing:'reference',text:'assisted'})
  assert.equal(initial.items[0].untilMs,1300)
  await act('hearWindow').click()
  await q('#clipStatus').filter({hasText:'客户'}).waitFor()
  await page.keyboard.press('Escape')
  await act('skipProof').click()
  await act('reviewCases').waitFor()
  await page.reload()
  await act('reviewCases').click()
  await q('#batchCount').filter({hasText:'勾选 1 项'}).waitFor()
  assert.equal(await q('.batchCase').count(),1)
  assert.equal(await q('#batchReply').isHidden(),true)
  await act('saveBatchCases').click()
  await q('#batchCount').filter({hasText:'已就绪 1 题'}).waitFor()
  await page.keyboard.press('Escape')
  const stored=await get('labels/'+test+'/cases')
  assert.equal(stored.length,1)
  assert.equal(JSON.parse(stored[0].rule).labelEvent.reference,'不要重复')
  await act('reviewSkip').click()
  await q('#proofForm').waitFor()
  await act('proofOther').click()
  await q('#saveProof').click()
  await act('reviewCases').waitFor()
  const after=(await get('labels/'+test)).data
  assert.equal(after.version,5)
  assert.equal(after.items[1].text,'四点见')
  assert.deepEqual(after.items[1].reviews,{timing:false,text:true,complete:false})
  const memory=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('vl-turn-guide-v1')))
  assert.deepEqual(memory.items[0].positions,[0,1])
  assert.doesNotMatch(JSON.stringify(memory),/未保存|重复|点见/)
  await post('labels/'+test,{version:5,index:1,item:{...timingPoint,startMs:1300,endMs:1800,status:'pending',text:'取消'},reviewBy:'assisted'})
  await page.reload()
  await q('.guideRows [data-state=changed]').waitFor()
  assert.equal(await act('guideConvert').isDisabled(),true)
  await page.emulateMedia({colorScheme:'dark'})
  await page.setViewportSize({width:1920,height:1080})
  await open(train)
  await q('#saveProof').click()
  await q('#proofItem option:only-child').filter({hasText:'片段 2'}).waitFor({state:'attached'})
  await act('skipProof').click()
  await act('reviewSkip').waitFor()
  assert.equal(await act('guideConvert').isDisabled(),true)
  assert.equal(await act('reviewCases').count(),0)
  assert.deepEqual(await get('labels/'+train+'/cases'),[])
  assert.deepEqual(errors,[])
  console.log('通过：逐段校对、修改保护、跨页恢复、按位置生成识别题、时序与来源保留、训练和旧版隔离')
 }finally{await browser.close()}
}
verify().catch(e=>{console.error(e);process.exitCode=1})
