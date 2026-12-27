const path=require('node:path')
const {chromium}=require('playwright')
const {fixture}=require('./fixture.cjs')

// 拦截所有请求，直接装载仓内前端。用合成记录覆盖多列、乱序、证据变化，不依赖日常库。
const root=path.resolve(__dirname,'../../../frontend')
const url='http://127.0.0.1:18769/voice-eval/'
async function workspace(size,repeats){
 const data=fixture(size,repeats),errors=[],previews=[]
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
 const context=await browser.newContext({viewport:{width:1366,height:768},serviceWorkers:'block'})
 context.setDefaultTimeout(5000)
 context.on('page',p=>{
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 })
 function response(api,args,body){
  if(api==='bootstrap')return {admin:true,sets:data.sets,samples:data.samples,targets:data.targets,jobs:[]}
  if(api==='activity')return {active:0,revision:'fixed'}
  if(api==='inspections/history')return data.history
  if(api==='inspections/read')return body.ids.map(data.state)
  if(api==='inspections/snapshot/preview'){
   previews.push(body)
   const side=job=>{
    const sample=data.job(job,body.candidate)
    const take=(t,k,i)=>({run:t.id,target:t.target,version:sample.names[t.target],status:t.status,source:job,
     verdict:t.result.verdict,reading:{...sample.scopeAnalysis.columns[k].items[i],input:null}})
    const calls=sample.rows.map((r,i)=>{
     const run=body.slot==='A'?r.a:r.b
     return {number:i+1,sample:r.sample,round:r.round,fingerprint:r.fingerprint,run:run.id,target:run.target,status:run.status,imported:false,proof:data.state(run.id),
      pair:{a:take(r.a,0,i),candidate:take(r.b,1,i),original:r.change}}
    })
    return {job,slot:body.slot,plan:sample.plan.signature,path:sample.plan.routeHash,rules:sample.plan.rules,versions:{},count:{},calls}
   }
   return {schema:2,scope:body,revision:'fixed',current:side(body.job),baseline:body.baseline?side(body.baseline):null}
  }
  if(api==='inspections/snapshots')return ['A','B','C'].map(slot=>({job:'now',candidate:'C',baseline:'base',title:'已存'+slot,id:'old-'+slot,slot,created:0}))
  if(api.startsWith('jobs/'))return data.job(api.slice(5),args.get('candidate')||'B')
  if(api.startsWith('calls/'))return {id:api.slice(6),job:'now',slot:'B',systemName:'合成版本',title:'定位练习',result:{verdict:'TIMELY',events:[],turns:[]}}
  if(api==='plan/coverage')return {plain:size,prompted:size,languages:{},recordedWires:{},deliveredWires:{}}
  if(api==='calls')return []
  throw Error('未预期的请求 '+api)
 }
 await context.route('**/*',async route=>{
  const req=route.request(),href=req.url()
  try{
   if(!href.startsWith(url))throw Error('不允许出站')
   const u=new URL(href),resource=u.pathname.slice(new URL(url).pathname.length)
   if(resource.startsWith('api/')){
    const api=resource.slice(4)
    if(req.method()!=='GET'&&!['inspections/read','inspections/snapshot/preview','plan/coverage','timing/review','answers/scan','answers/status'].includes(api))throw Error('禁止执行 '+api)
    const body=req.method()==='POST'?req.postDataJSON():null
    if(data.override&&await data.override(route,api,body,u.searchParams))return
    await route.fulfill({json:response(api,u.searchParams,body)})
   }else{
    const file=path.resolve(root,resource||'index.html')
    if(!file.startsWith(root+path.sep))throw Error('静态资源越界')
    await route.fulfill({path:file})
   }
  }catch(e){
   if(!/has been closed/.test(e.message))errors.push(e.message)
   await route.abort().catch(()=>{})
  }
 })
 const p=await context.newPage(),q=s=>p.locator(s),ix=k=>q('[data-ix="'+k+'"]')
 const ready=(selector,page=p)=>page.waitForFunction(selector=>!document.querySelector('main')?.inert&&document.querySelector(selector)!==null,selector)
 const nav=async(hash,selector)=>{await p.goto(url+'#'+hash);await ready(selector)}
 const confirm=async(key,accept=false)=>{
  let text
  p.once('dialog',async d=>{text=d.message();if(accept)await d.accept();else await d.dismiss()})
  await ix(key).click()
  return text
 }
 return {p,context,q,ix,data,errors,previews,ready,nav,confirm,close:()=>browser.close()}
}
module.exports={workspace}
