// 仅隔离实例。用已有测试 WAV 覆盖浏览器的输入设备，禁止访问操作系统麦克风。
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const tone=require('./support/tone.cjs')
const root=process.env.TEST_URL
assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9-]+\/$/.test(root)&&!['8761','8769','8080','18772'].includes(new URL(root).port))
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  const errors=[]
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status())})
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(base64=>{
   window.voiceTrack=null
   navigator.mediaDevices.getUserMedia=async()=>{
    const ctx=new AudioContext({sampleRate:16000})
    const node=ctx.createMediaStreamDestination()
    const source=ctx.createBufferSource()
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    source.buffer=await ctx.decodeAudioData(bytes.buffer)
    source.connect(node);await ctx.resume();source.start(ctx.currentTime+.9)
    window.voiceTrack=node.stream.getAudioTracks()[0];return node.stream
   }
  },tone().toString('base64'))
  page.setDefaultTimeout(10000)
  await page.goto(root+'#live',{waitUntil:'networkidle'})
  const target=await page.evaluate(async()=>{
   const data=await (await fetch('./api/bootstrap')).json()
   return data.targets.find(x=>x.enabled && x.kind==='ECHO')?.id
  })
  assert.ok(target,'请先在隔离实例添加本机回声')
  await page.selectOption('select[name=assistant]',target)
  await page.fill('input[name=seconds]','4')
  await page.locator('#experiment button.primary').click()
  const {get,post,waitFor,sample}=await import('./support/instance.mjs')
  const opener=await sample()
  const input={kind:'DUPLEX',title:'排队时不采集',opener:opener.id,goal:'回声',customer:target,assistant:target,seconds:3}
  const plan=await post('lab/preview',input)
  const blocker=await post('lab/jobs',{input,requestId:require('node:crypto').randomUUID(),signature:plan.signature,budget:0,authorized:false},202)
  await waitFor('lab/jobs/'+blocker.id,x=>x.status==='RUNNING')
  await page.locator('#approveExperiment button.primary').click()
  await page.getByText('正在排队，麦克风未启用').waitFor()
  assert.equal(await page.evaluate(()=>window.voiceTrack),null)
  const blockerState=await get('lab/jobs/'+blocker.id)
  assert.equal(blockerState.status,'RUNNING')
  await page.locator('.playbar audio').waitFor({timeout:20000})
  assert.equal(await page.evaluate(()=>window.voiceTrack?.readyState),'ended')
  const body=await page.locator('main').innerText()
  assert.ok(body.includes('助手有声'),body.slice(0,145))
  assert.deepEqual(errors,[])
  console.log('通过：隔离浏览器模拟麦克风输入、工作线程、实时帧收发、回声留存与结束时释放。')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
