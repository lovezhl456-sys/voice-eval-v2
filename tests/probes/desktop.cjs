const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const shots=process.env.PROBE_SHOTS
const ui=(p,s)=>p.locator('main '+s)
const tab=(p,pattern)=>p.locator('#workTabs [role=tab]').filter({hasText:pattern})
const button=(p,a)=>ui(p,'[data-p="'+a+'"]')
const input=(p,k)=>ui(p,'[name="'+k+'"]')
const ready=async(p,page)=>p.locator('main[data-route="'+page+'"][aria-busy=false]').waitFor()
const snapshot=async(p,key)=>{
 const result=await p.evaluate(()=>({w:innerWidth,h:innerHeight,y:Math.round(window.scrollY),doc:document.documentElement.scrollWidth,
  main:document.querySelector('main').dataset.route,theme:document.documentElement.dataset.theme,
  overflow:[...document.querySelectorAll('.probes .panel,.p-row,.p-attach,.p-audio,#workTabs')].filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.className)}))
 console.log(key,JSON.stringify(result))
 assert.ok(result.doc<=result.w+1)
 assert.deepEqual(result.overflow,[])
 // 固定导航和吸顶页签按实际视口留证，避免长图拼接把它们画进页面中部。
 if(shots)await p.screenshot({path:shots+'/'+key+'.png'})
}
const saved=async(p,selector,match)=>{
 const done=p.waitForResponse(r=>r.url().endsWith(match)&&r.request().method()==='POST')
 await selector.click()
 return done
}
async function isolated(test){
 const instance=await import('../support/instance.mjs')
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 const errors=[]
 const page=async(options={})=>{
  const p=await browser.newPage({viewport:{width:1366,height:768},colorScheme:'light',...options})
  p.setDefaultTimeout(9000)
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)})
  p.on('pageerror',e=>errors.push(e.message))
  return p
 }
 try{
  await test(instance,page)
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
const nav=async(p,hash,kind=hash.split('/')[0])=>{
 await p.evaluate(path=>{location.hash=path},hash)
 await ready(p,kind)
}
module.exports={ui,tab,button,input,ready,snapshot,saved,isolated,nav}
