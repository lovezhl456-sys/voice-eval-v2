// 使用隔离实例加目录夹具。所有被测系统与模型操作均保持禁用。
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const navigate=require('../support/navigation.cjs')

async function verify(){
 const {url}=await import('../support/instance.mjs')
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const page=await browser.newPage({viewport:{width:1280,height:720}})
 const q=s=>page.locator(s),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(8000)
 let admin=true,paused=false
 const target=(id,voiceRoute,enabled=true)=>({id,voiceRoute,enabled,revision:'rev-'+id,name:id,modes:['SINGLE'],kind:'STREAM'})
 const facets=[{suite:'fdb',family:'pause_handling',lang:'en',n:2,audio:2,clips:4,revision:'a'.repeat(40)},
  {suite:'fdb',family:'other',lang:'en',n:1,audio:0,clips:0,revision:'a'.repeat(40)}]
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url())
  if(u.origin!==new URL(url).origin||req.method()!=='GET'){
   errors.push('非目录请求 '+req.method());return route.abort()
  }
  const path=u.pathname.split('/api/')[1]
  if(path==='bootstrap'){
   const response=await route.fetch()
   const targets=[target('control','GPT_LIVE'),target('old','JAVA_ATD',false),target('unrelated',null),
    target('main','JAVA_ATD',!paused),target('legacy','GPT_LIVE',false)]
   if(paused)targets.unshift(target('latest','JAVA_ATD',false))
   return route.fulfill({response,json:{...await response.json(),targets,admin,archives:20,trends:true}})
  }
  if(path==='lab')return route.fulfill({json:{checks:[{id:'main',completed:7}],roles:[{name:'other-role'}]}})
  if(path==='materials')return route.fulfill({json:{facets,rows:[],total:u.searchParams.get('family')?2:3}})
  if(path==='materials/snapshots')return route.fulfill({json:[]})
  return route.continue()
 })
 try{
  await page.goto(url+'#targets')
  await q('[data-voice-route]').first().waitFor()
  const deferred=()=>page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>/\/(archive|benchmark-sources|materials)\.js$/.test(e.name)).length)
  assert.equal(await deferred(),0)
  for(const key of ['targets','models']){
   if(key==='models')await navigate(page,'#models')
   assert.deepEqual(await q('.voiceRoute').evaluateAll(ns=>ns.map(n=>n.dataset.voiceRoute)),['JAVA_ATD','GPT_LIVE'])
   assert.deepEqual(await q('.routeVersion > b').allTextContents(),['main','control'])
   assert.equal(await q('.voiceRoute').evaluateAll(ns=>ns[0].offsetTop===ns[1].offsetTop),true)
   assert.doesNotMatch(await q('main').innerText(),/other-role|unrelated|legacy|rev-old/)
   if(key==='models')assert.match(await q('main').innerText(),/成功 7 通/)
  }
  paused=true
  await navigate(page,'#targets')
  assert.deepEqual(await q('.routeVersion > b').allTextContents(),['latest','control'])
  assert.equal(await q('[data-act="toggle:latest"]').innerText(),'启用')
  await navigate(page,'#bench')
  assert.equal(await deferred(),2)
  assert.equal(await q('.sourceCard a[rel~=noreferrer]').count(),1)
  await q('[data-act="catalogSuite:fdb"]').click()
  await q('.benchmarkInfo summary').click()
  assert.deepEqual(await q('.sourceNumbers b').allTextContents(),['3','2','1','4'])
  await q('[data-benchmark-pick=family][value=pause_handling]').click()
  await page.getByText(/2 条 · 已选/).first().waitFor()
  assert.equal(await q('#catalogFilter [name=family]').inputValue(),'pause_handling')
  admin=false
  await navigate(page,'#targets')
  assert.equal(await q('main [data-act^="toggle:"],#nav [href="#insight"],#nav [href="#validation"]').count(),0)
  assert.equal(await q('aside').evaluate(el=>el.scrollHeight<=el.clientHeight+1),true)
  assert.deepEqual(errors,[])
  console.log('通过双路线、旧版本收起、重新启用、标注权限和基准分组筛选。')
 }finally{await browser.close()}
}
verify().catch(e=>{console.error(e);process.exitCode=1})
