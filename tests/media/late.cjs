const assert=require('node:assert/strict')
const {browser}=require('./browser-tools.cjs')

async function check({url,p,click,q,ready,snap,errors,artifact}){
 const {three,add,run}=await import('./fixtures.mjs')
 const input=await Promise.all([add(three(false),'早先请求'),add(three(true),'复跑选择')])
 const plan=await run(input.map(s=>s.id))
 const [a,b]=plan.rows
 let release,completed,received
 const gate=new Promise(resolve=>{release=resolve})
 const done=new Promise(resolve=>{completed=resolve})
 const arrived=new Promise(resolve=>{received=resolve})
 await p.route('**/api/media/runs/'+a.id+'/review',async route=>{
  const response=await route.fetch()
  received()
  await gate
  await route.fulfill({response}).catch(()=>{})
  completed()
 },{times:1})
 await p.goto(url+'#validation/media/run~'+a.id)
 await arrived
 await p.goto(url+'#validation/media/run~'+b.id)
 await ready('[data-plot]')
 const verify=async()=>{
  const current=await q('.mr-heading p').innerText()
  assert.match(current,new RegExp(b.id.slice(0,10)))
  assert.doesNotMatch(current,new RegExp(a.id.slice(0,10)))
  assert.equal(await q('[name=delivery]').inputValue(),b.id)
  assert.match(await q('.mr-result').innerText(),/640/)
 }
 await verify()
 release()
 await done
 await p.waitForTimeout(160)
 await verify()
 await snap('17-旧响应晚到','.mr-result')
 assert.equal(errors.length,0)
 const urlJob=url+'api/media/jobs/'+plan.job.id
 await p.route(urlJob,route=>route.fulfill({status:503,contentType:'application/json',json:{message:'合成读取失败'}}),{times:1})
 await p.goto(url+'#validation/media/job~'+plan.job.id)
 await ready('[data-mr=read]')
 assert.ok((await q('[data-message]').innerText()).includes('合成读取失败'))
 await snap('18-单次读取失败','[data-mr=read]')
 await click('[data-mr=read]')
 await ready('[data-rows] table')
 assert.equal(await p.locator('[data-rows] tbody tr').count(),2)
 await snap('19-重读未重复提交','[data-rows]')
 const expected=errors.filter(x=>String(x).startsWith('503 ')||String(x).includes('status of 503'))
 assert.ok(expected.length>=1)
 assert.equal(expected.length,errors.length)
 await artifact('延迟与重试.json',{first:a.id,current:b.id,task:plan.job.id,onlyExpectedErrors:expected})
 errors.length=0
 console.log('PASS 晚到、失败恢复、原两行',plan.job.id)
}
browser(check,1366,768,'dark').catch(e=>{console.error(e);process.exitCode=1})
