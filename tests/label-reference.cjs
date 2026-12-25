const assert=require('node:assert/strict')
const {chromium}=require('playwright')

async function run(){
 const {get,post,url,seed}=await import('./support/instance.mjs')
 const {trackForm}=await import('./support/label-fixture.mjs')
 const title='原文核对 '+seed
 const ids=[]
 for(let i=0;i<3;i++){
  const form=trackForm(title+' · '+i)
  form.set('name',title)
  ids.push((await post('labels/tracks',form)).ids[0])
 }
 const endpoint='labels/materials/references'
 const rows=ids.map(id=>({id,version:1}))
 const denied=await post(endpoint+'/preview',rows)
 assert.ok(denied.every(r=>r.notice&&!r.reference&&!r.signature&&!r.track))
 await post(endpoint+'/preview',[rows[0],rows[0]],400)
 await post(endpoint,{...rows[0],signature:'x',confirmed:true},400)
 await post(endpoint,{...rows[0],signature:'x',confirmed:false},400)
 const original=(await get('labels/'+ids[0])).data
 assert.equal(original.version,1)
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  p.setDefaultTimeout(8000)
  const q=s=>p.locator(s),errors=[],order=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status())})
  // 无公开原集的 CI 只模拟核对界面的只读列表。真实写入在带离线材料的实例另验。
  const api=url+'api/'
  await p.route(api+'labels',async route=>{
   const response=await route.fetch(),data=await response.json()
   for(const r of data)if(ids.includes(r.id)){
    r.title=title+' · '+[10,2,3][ids.indexOf(r.id)]
    r.sourceId='material:'+r.id
   }
   await route.fulfill({response,json:data})
  })
  await p.route(api+endpoint+'/preview',async route=>{
   const entries=route.request().postDataJSON()
   order.push(...entries.map(x=>x.id))
   await route.fulfill({json:entries.map((r,i)=>({...r,existing:-1,track:i===2?'':original.track,duration:original.durationMs,
     starts:[0,900],crossCheck:'agree',different:i===1,reference:'别说了',prediction:i===1?'说了':'别说了。',
     signature:i===2?'':'mock',notice:i===2?'来源待核':'',caution:''}))})
  })
  await p.route(api+endpoint,async route=>{errors.push('不应写入');await route.abort()})
  await p.goto(url+'#labels')
  await q('#labelBatch').selectOption({value:title})
  await q('#labelAll').check()
  await q('[data-act=referenceSelected]').click()
  await q('.refFilters button[value=sameMiss]').waitFor()
  assert.deepEqual(order,[ids[1],ids[2],ids[0]])
  assert.equal(await q('.refList input:checked').count(),0)
  assert.ok(await q('#refSave').isDisabled())
  assert.equal(await q('.refFocus mark').first().textContent(),'别')
  assert.match(await q('.refFilters button[value=sensitive]').innerText(),/1$/)
  await q('.refJumps button').last().click()
  await p.waitForFunction(()=>document.querySelector('.refFocus audio')?.currentTime>=.58)
  await q('.refRow button[aria-pressed=true]').focus()
  await p.keyboard.press('ArrowUp')
  assert.equal(await q('.refFocus mark').count(),0)
  await q('#refMatches').click()
  assert.equal(await q('.refList input:checked').count(),1)
  await q('.refFilters button[value=sameMiss]').click()
  assert.equal(await q('.refList input:checked').count(),0)
  assert.match(await q('#refStatus').innerText(),/筛选外 1/)
  await q('#refClear').click()
  assert.ok(await q('#refSave').isDisabled())
  await q('.refFilters button[value=skipped]').click()
  assert.equal(await q('.refList input:enabled').count(),0)
  assert.equal(await q('.refFocus audio').count(),0)
  await p.keyboard.press('Escape')
  assert.deepEqual(errors,[])
  console.log('通过：非原集拒绝、原题稳定排序、分歧过滤、按预标位置回听、键盘切换和跨筛选勾选。')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
