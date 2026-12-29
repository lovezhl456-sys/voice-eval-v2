// 只操作独立测试实例。测试页面只允许读取、追加判据及保存复听意见。
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {readFile}=require('node:fs/promises')
async function workspace(job,{candidate='B',width=1366,height=768,theme='light',modify,context}={}){
 const {url}=await import('../../support/instance.mjs')
 const browser=context?.browser()||await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const ctx=context||await browser.newContext({viewport:{width,height},colorScheme:theme,locale:'zh-CN',serviceWorkers:'block'})
 const p=await ctx.newPage()
 const errors=[],blocked=[],posts=[]
 const allow=new Set(['inspections/read','inspections/pairs','inspections/rubric','inspections/review','labels/semantic/linked','labels/semantic/confirm'])
 p.setDefaultTimeout(7000)
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',route=>{
  const req=route.request(),href=req.url(),path=href.slice(url.length).split('?')[0]
  if(!href.startsWith(url)||req.method()!=='GET'&&!(req.method()==='POST'&&path.startsWith('api/')&&allow.has(path.slice(4)))){
   blocked.push([req.method(),path]);return route.abort()
  }
  if(req.method()==='POST')posts.push({name:path.slice(4),body:req.postDataJSON()})
  if(modify)return modify(route,path)
  return route.continue()
 })
 const q=s=>p.locator(s),ix=k=>q('[data-ix="'+k+'"]'),action=k=>q('[data-pair="'+k+'"]')
 const nav=async (filter='')=>{
  await p.goto(url+'#insight/'+job.id+'/'+candidate+'?tab=records&metric=unknown'+filter)
  await q('main[aria-busy=false] #ixTable').waitFor()
  await q('#theme').selectOption(theme)
 }
 const open=async n=>{
  await ix('pair:'+n).click()
  await q(n==='list'?'#prCount':'#prTitle').waitFor()
 }
 const field=name=>q('#pairOpinion [name="'+name+'"]')
 const setReview=async (outcome,note='合成意见')=>{
  await field('reviewer').fill('隔离核对员')
  await field('outcome').selectOption(outcome)
  for(const k of ['intent','subject','coverage'])await field(k).selectOption(k==='subject'&&outcome==='OFF_TOPIC'?'NO':'YES')
  await field('reason').fill(note)
 }
 const save=async(mode='save',double=false)=>{
  const btn=q('#pairOpinion button[value="'+mode+'"]')
  const wait=p.waitForResponse(r=>r.url().endsWith('inspections/review'))
  if(double)await btn.evaluate(b=>{b.click();b.click()})
  else await btn.click()
  const response=await wait
  if(response.ok()){
   const run=response.request().postDataJSON().run
   const side=job.rows.some(r=>r.a?.id===run)?'A':candidate
   await p.waitForFunction(side=>!document.querySelector('#pairBox')?.inert&&
    document.querySelector('#pairNotice:not([hidden])')?.textContent.startsWith(side+' 侧意见 v'),side)
  }
  else await q('#pairNotice.pr-alert').waitFor()
  return response.status()
 }
 const exportList=async()=>{
  const [file]=await Promise.all([p.waitForEvent('download'),action('export').click()])
  const data=JSON.parse(await readFile(await file.path(),'utf8'));await file.delete()
  return data
 }
 const check=()=>assert.deepEqual({errors,blocked},{errors:[],blocked:[]})
 return {p,q,ix,action,nav,open,check,posts,field,setReview,save,exportList,close:()=>context?p.close():browser.close()}
}
module.exports={workspace}
