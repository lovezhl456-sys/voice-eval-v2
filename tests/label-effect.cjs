const assert=require('node:assert/strict')
const {readFile}=require('node:fs/promises')
const {chromium}=require('playwright')

async function run(){
 const {url,post,get,seed}=await import('./support/instance.mjs')
 const {trackForm}=await import('./support/label-fixture.mjs')
 const root='labels/prelabel/effect'
 assert.equal((await fetch(url+'api/'+root+'?task=missing-'+seed)).status,400)
 const id=(await post('labels/tracks',trackForm('只读核对 '+seed))).ids[0]
 const src=(await get('labels/'+id)).data
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}}),q=s=>p.locator(s)
  const errors=[],mutations=[]
  p.setDefaultTimeout(7500)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status())})
  p.on('request',r=>{if(r.method()!=='GET')mutations.push(r.method())})
  // CI 不安装模型。只模拟只读批次结果，音频使用隔离服务生成的双段合成波形。
  const reading=(text,edits,check='agree')=>({text,score:{edits,length:3},starts:[0,900],check})
  const rows=[
   {prediction:reading('可以',1),first:reading('不可以',0)},
   {prediction:reading('不可以。',0,'different'),first:reading('可以',1)},
   {prediction:reading('不可以',0,'unknown')},
   {notice:'本机原集未找到相同音轨',state:'FAILED',track:'',reference:''}
  ].map((v,i)=>({id:id+i,number:'素材'+i,version:2,state:'COMPLETED',title:seed+'第'+i+'份',uploaded:i===0,duration:1800,
     track:src.track,reference:'不可以',...v}))
  const batches=['first','again'].map((task,i)=>({task,title:seed+'第'+i+'批',created:Date.now()-i*1000,total:4,completed:3,elapsed:2030}))
  const api=url+'api/'
  await p.route(api+'bootstrap*',async route=>{
   const response=await route.fetch()
   await route.fulfill({response,json:{...await response.json(),originalRecordings:true}})
  })
  await p.route(api+root+'*',route=>{
   const task=new URL(route.request().url()).searchParams.get('task')||'first'
   return route.fulfill({json:{batches,task,rows:task==='first'?rows:[rows[3]]}})
  })
  await p.goto(url+'#labels/effect')
  await q('#effectBatch').waitFor()
  assert.deepEqual(await q('.effectStats b').allInnerTexts(),['3 / 4','2 / 3','11.11%','1 / 1'])
  assert.match(await q('.effectBasis').innerText(),/恢复相符 1 份，新增偏差 1 份/)
  assert.equal(await q('.refFocus mark').first().innerText(),'不')
  assert.equal(await q('.refFocus a').getAttribute('href'),'#labels/'+rows[0].id+'/2')
  await q('.refFilters button[value=sensitive]').click()
  assert.equal(await q('.refList button').count(),1)
  assert.match(await q('.refFocus .asrNote').innerText(),/数字或否定/)
  await q('.refFilters button[value=missed]').click()
  assert.equal(await q('.refList button').count(),1)
  await q('.refJumps button').last().click()
  await p.waitForFunction(()=>document.querySelector('.refFocus audio')?.currentTime>.59)
  await q('.refFilters button[value=all]').click()
  await q('.refRow button[aria-pressed=true]').focus()
  await p.keyboard.press('ArrowDown')
  assert.match(await q('.effectFirst').innerText(),/恢复相符/)
  await p.reload()
  await q('.effectFirst').waitFor()
  assert.match(await q('.effectFirst').innerText(),/恢复相符/)
  const event=p.waitForEvent('download')
  await q('#effectDownload').click()
  const text=await readFile(await (await event).path(),'utf8')
  assert.equal(text.trim().split('\n').length,5)
  for(const key of [seed,src.track,id,'不可以','素材','http:'])assert.ok(!text.includes(key))
  await q('#effectBatch').selectOption('again')
  await q('.refFocus .warn').waitFor()
  assert.deepEqual(await q('.effectStats b').allInnerTexts(),['0 / 1','—','—','—'])
  assert.equal(await q('.refFocus audio').count(),0)
  assert.deepEqual(mutations,[])
  assert.deepEqual(errors,[])
  assert.deepEqual((await get('labels/'+id)).data,src)
  console.log('通过预标效果页的整条与字符分母、首轮对照、双路漏错、回听、重载、无证据与脱敏下载')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
