// 在全拦截的合成页面延迟确认时的证据核对。任何错误发出的请求都在页面内截获。
const assert=require('node:assert/strict')
const {workspace}=require('../../insight/scope/workspace.cjs')
async function run(){
 const {p,q,nav,ready,data,errors,close}=await workspace(2,1)
 const sent=[]
 let wait=null
 function facts(input){
  const steps=input.samples.map(sample=>({sample,slot:'A',target:'A',round:1,source:'',reuse:false}))
  return {...input,steps,total:2,estimate:.5,basis:'',basisSlot:'',rules:'test',routeHash:'route'}
 }
 const cohort={samples:2,grouped:2,groups:2,fresh:2,seen:0,overlap:0,unknownSpeakers:0,protectedRun:false}
 try{
  await p.route('**/api/plan/references',r=>r.fulfill({json:{batches:[],truncated:false}}))
  await p.route('**/api/plan/steps',async r=>{
   const input=r.request().postDataJSON()
   const delay=wait
   if(delay){wait=null;delay.ready();await delay.release}
   await r.fulfill({json:{...facts(input),columns:[{target:'A',slot:'A',unit:.25,inputs:['one','two']}],
    fingerprints:['one','two'],basisRuns:[],origins:[],revision:'same',benchmark:{available:false,seen:[]},holdout:{...cohort,eligible:true}}})
  })
  await p.route('**/api/preflight',r=>r.fulfill({json:{...facts(r.request().postDataJSON()),external:true,
    disclosure:['合成接口'],signature:'only-test',cohort:{...cohort,stamp:'a'.repeat(64)}}}))
  await p.route('**/api/jobs',r=>{
   const {authorized,budget,holdoutStamp}=r.request().postDataJSON()
   sent.push({authorized,budget,protected:!!holdoutStamp})
   return r.fulfill({status:409,json:{message:'合成拦截。禁止执行。'}})
  })
  await nav('new','#jobName')
  await q('[data-act="use:full"]').click()
  await q('#systemChoice input[value="A"]').check()
  await q('#purpose [data-toggle]').click()
  await ready('#purpose[data-status=ready]')
  await q('#preview').click()
  await q('#confirm').waitFor()
  const auth=q('#confirm [name=authorized]'),money=q('#confirm [name=budget]'),first=q('#confirm [name=protectHoldout]')
  const submit=q('#confirm button.primary')
  for(const [label,edit]of [['撤回授权',()=>auth.uncheck()],['降低预算',()=>money.fill('0.01')],['取消首测保护',()=>first.uncheck()]]){
   await auth.check();await money.fill('0.50');await first.check()
   let arrive,resume
   const started=new Promise(ok=>{arrive=ok})
   wait={ready:arrive,release:new Promise(ok=>{resume=ok})}
   await submit.click()
   await started
   await edit()
   resume()
   await q('#confirm button.primary:enabled').waitFor()
   assert.deepEqual(sent,[],label+' 后仍使用旧表单')
   assert.match(await q('dialog #error').innerText(),/确认项已变化/)
   console.log('PASS 证据核对期间'+label+'，未发送申请')
  }
  assert.deepEqual(errors,[])
  assert.equal(data.samples.length,2)
 }finally{await close()}
}
run().catch(e=>{console.log(e);process.exitCode=1})
