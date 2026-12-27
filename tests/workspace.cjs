const navigate=require('./support/navigation.cjs')
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const url=process.env.TEST_URL
assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9-]+\/$/.test(url)&&!['8761','8769','8080'].includes(new URL(url).port))
async function verify(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 const page=await browser.newPage({viewport:{width:1366,height:840}})
 page.setDefaultTimeout(5000)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)})
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,120))})
 try{
  await page.goto(url,{waitUntil:'networkidle'})
  const links=await page.locator('#nav a').evaluateAll(xs=>xs.map(x=>x.hash))
  assert.deepEqual(await page.locator('#nav > a').evaluateAll(xs=>xs.map(x=>x.hash)),['#home','#labels'])
  assert.equal(await page.locator('#nav > details').count(),5)
  assert.equal(new Set(links).size,links.length)
  assert.ok(!links.includes('#archive'))
  assert.ok(links.includes('#library')&&links.includes('#models')&&links.includes('#targets'))
  for(const hash of links){
   if(hash!=='#home')await navigate(page,hash)
   await page.waitForSelector('#nav a[href="'+hash+'"][aria-current]')
   await page.waitForSelector('main[aria-busy="false"][data-route="'+hash.slice(1)+'"]')
   await page.waitForLoadState('networkidle')
   const main=await page.locator('main').innerText()
   assert.ok(main&&!main.includes('暂时无法打开页面'),hash+' '+main.slice(0,65))
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),hash+' overflow')
   console.log(hash, main.split('\n')[0].slice(0,28))
  }
  await page.selectOption('#theme','dark')
  const route=async hash=>{
   await page.goto(url+'#'+hash)
   await page.waitForSelector('#nav a[aria-current][href="#'+hash+'"]')
   await page.waitForSelector('main[aria-busy="false"][data-route="'+hash+'"]')
   const target={bench:'#catalogFilter,main .empty',duplex:'select[name=scenario]',live:'#experiment',models:'[data-act="addRole"],.voiceRoute',calls:'#callFilters',compare:'#versions,main .empty'}
   if(target[hash])await page.waitForSelector(target[hash])
   await page.waitForLoadState('networkidle')
  }
  await route('bench')
  const hallu=page.locator('[data-act="catalogSuite:hallufdb"]')
  if(await hallu.count()){
   await hallu.click()
   await page.getByText(/1000 条 · 已选/).waitFor()
   await page.locator('[data-act^="catalogItem:"]').first().click()
   await page.locator('dialog audio').first().waitFor()
   assert.equal(await page.locator('dialog audio').count(),2)
   await page.keyboard.press('Escape')
  }
  await route('duplex')
  assert.equal(await page.locator('select[name=scenario] option').count(),16)
  await page.selectOption('select[name=scenario]','3')
  assert.ok((await page.locator('[name=goal]').inputValue()).length>0)
  await route('live')
  await page.locator('select[name=assistant]').waitFor()
  await route('models')
  await page.locator('[data-act="addRole"]').click()
  await page.waitForSelector('#roleForm')
  await page.keyboard.press('Escape')
  await route('calls')
  const first=page.locator('a[href^="#calls/"]').filter({hasText:'逐轮听评'}).first()
  if(await first.count()){
   await first.click()
   await page.waitForSelector('#voteForm')
   assert.equal(await page.locator('main canvas').count(),3)
   await page.locator('main a[href^="#hear/"]').first().click()
   await page.waitForSelector('#source')
   assert.ok(await page.locator('#source').inputValue())
  }
  await route('compare')
  const choices=page.locator('#versions [data-batch]')
  if(await choices.count()){
   const match=await choices.first().locator('option').evaluateAll(xs=>xs.find(x=>x.textContent.includes('同题对比'))?.value)
   if(match){
    await choices.first().selectOption(match)
    await page.locator('[data-act="wholeBatch"]').click()
    await page.getByRole('button',{name:'生成对比报告'}).click()
    await page.waitForSelector('#matrixRows')
    await page.selectOption('#changeFilter','退步')
    assert.equal(await page.locator('#matrixRows tbody tr').count(),4)
   }
  }
  assert.deepEqual(errors,[])
  console.log('通过：导航、深色、原声、对练场景、录音裁判、模型中心、可用的对比与听评。')
 }catch(err){console.log(errors);console.log(page.url().split('#')[1]?.split('/')[0],(await page.locator('main').innerText()).slice(0,75));throw err}
 finally{await browser.close()}
}
verify().catch(err=>{console.error(err);process.exitCode=1})
