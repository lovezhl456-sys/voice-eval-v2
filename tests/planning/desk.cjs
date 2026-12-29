// 只在 support/instance 校验过的合成环境使用。保留浏览器实际送出的请求体供断言。
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
async function desk(){
 const {url}=await import('../support/instance.mjs')
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const p=await browser.newPage({viewport:{width:1366,height:768},serviceWorkers:'block'})
 p.setDefaultTimeout(10000)
 const q=s=>p.locator(s),act=s=>q('[data-act="'+s+'"]')
 const errors=[],sent=[],previews=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url().split('/api/')[1]?.split('?')[0]])})
 await p.route('**/*',route=>{
  const request=route.request(),href=request.url()
  if(!href.startsWith(url)){errors.push('非隔离请求');return route.abort()}
  if(request.method()==='POST'){
   if(href===url+'api/jobs')sent.push(request.postDataJSON())
   if(href===url+'api/preflight')previews.push(request.postDataJSON())
  }
  return route.continue()
 })
 const ready=selector=>p.waitForFunction(s=>!!document.querySelector('main[aria-busy="false"]:not([inert]) '+s),selector)
 const nav=async(path,selector)=>{await p.goto(url+'#'+path);await ready(selector)}
 const draft=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('vl-draft')))
 const reload=async selector=>{await p.reload();await ready(selector)}
 const side=async key=>{
  const item=q('#nav a[href="#'+key+'"]')
  if(!await item.isVisible())await item.locator('xpath=ancestor::details[1]/summary').click()
  await item.click()
 }
 const target=id=>q('#systemChoice input[value="'+id+'"]')
 async function preview(){
  const result=p.waitForResponse(r=>r.url()===url+'api/preflight')
  await q('#preview').click()
  const plan=await (await result).json()
  await q('#confirm').waitFor()
  return plan
 }
 async function submit(){
  const response=p.waitForResponse(r=>r.url()===url+'api/jobs'&&r.request().method()==='POST')
  await q('#confirm button.primary').click()
  const result=await response
  assert.equal(result.status(),202)
  const {jobId}=await result.json()
  await p.waitForURL('**/#report/'+jobId)
  assert.deepEqual((await draft()).samples,[])
  assert.equal(await p.evaluate(()=>!!sessionStorage.getItem('vl-draft-edit')||!!JSON.parse(sessionStorage.getItem('vl-draft-state')).undo),false)
  return jobId
 }
 return {p,q,act,errors,previews,sent,ready,nav,draft,reload,side,target,preview,submit,close:()=>browser.close()}
}

// 暂缓真实响应，放行后等浏览器刷新显示再核对。
async function hold(page,pattern){
 let resume,arrived,finished
 const received=new Promise(resolve=>{arrived=resolve})
 const release=new Promise(resolve=>{resume=resolve})
 const done=new Promise(resolve=>{finished=resolve})
 await page.route(pattern,async route=>{
  const result=await route.fetch()
  arrived()
  await release
  await route.fulfill({response:result})
  finished()
 },{times:1})
 return {received,finish:async()=>{resume();await done;await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1)))))}}
}

module.exports={desk,hold}
