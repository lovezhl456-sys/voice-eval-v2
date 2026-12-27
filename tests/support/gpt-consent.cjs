const assert=require('node:assert/strict')

// 只在隔离实例的合成录音上验证交互，拦下所有提交，不要求工作站有模型或凭据。
module.exports=async function checkConsent(browser,url,job){
 const p=await browser.newPage({viewport:{width:1366,height:768}})
 p.setDefaultTimeout(10000)
 const sent=[],errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/api/answers/available',r=>r.fulfill({json:{speech:true,judge:true,examples:false}}))
 await p.route('**/api/answers/preview',r=>{
  const input=r.request().postDataJSON()
  return r.fulfill({json:{items:input.ids.map(run=>({run,state:'NEW'})),model:input.model,
   signature:'offline',asr:'1'.repeat(64),judge:input.judge?'2'.repeat(64):''}})
 })
 await p.route('**/api/answers/start',r=>{
  const input=r.request().postDataJSON()
  sent.push(input)
  return r.fulfill({json:{items:input.selection.ids.map(run=>({run,state:'NEW'}))}})
 })
 try{
  await p.goto(url+'#labels/answers/'+job+'~B')
  await p.locator('[data-op=start]').click()
  const button=p.locator('#ansNext'),mode=p.locator('#ansMode'),consent=p.locator('#sendGPT')
  await p.locator('#ansPickAll').check()
  await mode.selectOption('judge')
  await button.click()
  await consent.waitFor()
  assert.equal(await button.isDisabled(),true)
  assert.match(await p.locator('#ansProcess').innerText(),/GPT-6\.3 Astra/)
  await consent.check()
  assert.equal(await button.isEnabled(),true)
  await p.locator('#ansStart [data-pick]').first().uncheck()
  assert.equal(await consent.count(),0)
  assert.equal(sent.length,0)
  await button.click()
  await consent.waitFor()
  assert.equal(await consent.isChecked(),false)
  await mode.selectOption('text')
  await button.click()
  await p.locator('#ansNext:not(:disabled)').waitFor()
  assert.equal(await consent.count(),0)
  await mode.selectOption('judge')
  await button.click()
  await consent.check()
  await button.click()
  await p.locator('#ansStart').waitFor({state:'hidden'})
  assert.equal(sent.length,1)
  assert.equal(sent[0].selection.judge,true)
  assert.equal(sent[0].allowExternalText,true)
  assert.deepEqual(errors,[])
 }finally{await p.close()}
}
