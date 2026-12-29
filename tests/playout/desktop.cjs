// 只读浏览器步骤既能在集成入口执行，也能复验已有隔离投递。
const assert=require('node:assert/strict')
const {readFile}=require('node:fs/promises')
const {chromium}=require('playwright')

async function desktop({width=1366,height=768,theme='light',keyboard=false,intercept}={}){
 const {url}=await import('../support/instance.mjs')
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const p=await browser.newPage({viewport:{width,height},colorScheme:theme,locale:'zh-CN',serviceWorkers:'block'})
 const errors=[],requests=[]
 p.setDefaultTimeout(10000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,170))})
 p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])})
 await p.route('**/*',route=>{
  const req=route.request(),path=req.url().slice(url.length).split('?')[0]
  const allowed=['api/answers/scan','api/answers/status','api/inspections/read','api/labels/semantic/linked','api/inspections/pairs','api/answers/overview']
  if(!req.url().startsWith(url)||!(req.method()==='GET'||req.method()==='POST'&&allowed.includes(path))){
   errors.push(['blocked',req.method(),path])
   return route.abort()
  }
  requests.push(path)
  return intercept?intercept(route,path):route.continue()
 })
 const q=selector=>p.locator(selector)
 const ready=async selector=>{
  await q(selector).first().waitFor()
  await q('main[aria-busy=false]').waitFor()
 }
 const nav=async(hash,selector)=>{
  await p.goto(url+'#'+hash)
  await ready(selector)
  await q('#theme').selectOption(theme)
 }
 const report=async(id,column='B')=>{
  await nav('report/'+id+'/all?vs='+column,'.po-report')
  await q('.ivaLoad').waitFor({state:'hidden'})
 }
 const press=async item=>{
  const el=typeof item==='string'?q(item):item
  if(!keyboard)return el.click()
  await el.focus()
  assert.ok(await el.evaluate(b=>b===document.activeElement))
  await el.press('Enter')
 }
 const download=async (item,path)=>{
  const [file]=await Promise.all([p.waitForEvent('download'),press(item)])
  if(path)await file.saveAs(path)
  const data=JSON.parse(await readFile(await file.path(),'utf8'))
  await file.delete()
  return data
 }
 const fit=async()=>{
  const wrong=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.po-panel,.po-summary,.po-report,.po-panel .table-wrap,.po-stat,.po-key,.po-ops')]
   .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth]))
  assert.deepEqual(wrong,[])
 }
 return {p,q,press,ready,nav,report,download,errors,requests,fit,check:()=>assert.deepEqual(errors,[]),close:()=>browser.close()}
}
module.exports={desktop}
