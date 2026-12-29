const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const {chromium}=require('playwright')
const {TEST_URL,MEDIA_OUTPUT}=process.env

exports.browser=async function browser(task,width=1366,height=768,theme='light'){
 const {url}=await import('../support/instance.mjs')
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const p=await browser.newPage({viewport:{width,height},colorScheme:theme,acceptDownloads:true})
 const folder=MEDIA_OUTPUT&&MEDIA_OUTPUT+'/'+width+'-'+theme
 if(folder)await fs.mkdir(folder,{recursive:true})
 const errors=[],network=[],steps=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,150))})
 p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push('意外请求 '+new URL(r.url()).origin)})
 p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url().split('/api/').pop())})
 p.on('requestfinished',async r=>{
  if(!r.url().startsWith(url))return
  const size=await r.sizes().catch(()=>null)
  const path=r.url().slice(url.length).split('?')[0].replace(/[a-f0-9]{32}/g,'投递')
  network.push({method:r.method(),path,bytes:size?.responseBodySize??null})
 })
 p.setDefaultTimeout(6500)
 const q=s=>p.locator(s).first(),ready=s=>q(s).waitFor(),press=s=>q(s).press('Enter')
 const click=s=>q(s).click(),fill=(s,n)=>q(s).fill(String(n))
 const action=name=>'[data-mr="'+name+'"]'
 const act=name=>click(action(name)),key=name=>press(action(name))
 const artifact=async(name,data)=>{if(folder)await fs.writeFile(folder+'/'+name,typeof data==='object'&&!Buffer.isBuffer(data)?JSON.stringify(data,null,2):data)}
 const file=async(name,op)=>{
  const [download]=await Promise.all([p.waitForEvent('download'),op()])
  const bytes=await fs.readFile(await download.path())
  await artifact(name,bytes)
  await download.delete()
  return bytes
 }
 async function snap(name,selector,fullPage=false){
  if(selector){
   await ready(selector)
   await q(selector).scrollIntoViewIfNeeded()
  }
  const state=await p.evaluate(()=>{
   const bounds=[...document.querySelectorAll('.mr .panel,.mr .mr-input,.mr .buttons,.mr .mr-columns,.mr .mr-tabs')].filter(e=>
    !e.closest('.table-wrap')&&e.clientWidth>0&&e.scrollWidth-e.clientWidth>3).map(n=>[n.className,n.clientWidth,n.scrollWidth])
   return {width:document.documentElement.scrollWidth,theme:document.documentElement.dataset.theme,hash:location.hash,overflow:bounds}
  })
  steps.push({name,...state})
  if(folder)await p.screenshot({path:folder+'/'+name+'.png',fullPage,animations:'disabled'})
  assert.equal(state.width,width,name+' 页面溢出')
  assert.deepEqual(state.overflow,[],name+' 组件溢出')
  assert.equal(state.theme,theme)
 }
 const hooks={q,ready,press,click,fill,action,act,key,artifact,file,snap,p,steps,errors,url}
 try{
  await task(hooks)
  assert.deepEqual(errors,[])
 }catch(e){
  if(folder)await p.screenshot({path:folder+'/失败时.png',fullPage:true}).catch(()=>{})
  console.error('路径',p.url(),'页面末段',(await q('main').innerText().catch(()=>'' )).slice(-380),errors)
  throw e
 }finally{
  await artifact('浏览器记录.json',{width,height,theme,steps,errors,network})
  await browser.close()
 }
}
