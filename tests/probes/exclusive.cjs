// 全部输入由回环目标和浏览器合成轨提供。切换与关闭分别走工作台的离页保护。
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {isolated,ready,tab,snapshot}=require('./desktop.cjs')

async function guard(p,agree,expected,close=false){
 const request=p.waitForEvent('dialog')
 const control=close?p.locator('#workTabs .workTab:has([aria-selected=true]) [data-x]'):tab(p,'总览')
 const acting=control.click()
 const question=await request
 const message=question.message()
 await (agree?question.accept():question.dismiss())
 await acting
 assert.match(message,expected)
 if(agree)await p.waitForFunction(()=>document.querySelector('main[aria-busy=false]')&&!location.hash.startsWith('#study/')&&location.hash!=='#labels/guide')
 console.log(close?'关闭':'切换',agree?'确认':'取消',message)
}
async function exercise({url,post,waitFor,register,sample,seed,get},page){
 const {trackForm}=await import('../support/label-fixture.mjs')
 const p=await page()
 await p.addInitScript(()=>{
  window.meters=[]
  class Meter extends AudioContext{
   constructor(...args){super(...args);meters.push(this)}
  }
  window.AudioContext=Meter
  navigator.mediaDevices.getUserMedia=async()=>{
   const ctx=window.sourceContext=new Meter({sampleRate:16000})
   const dest=ctx.createMediaStreamDestination(),osc=ctx.createOscillator()
   osc.connect(dest);osc.start();await ctx.resume()
   window.fakeTrack=dest.stream.getAudioTracks()[0]
   return dest.stream
  }
 })
 const q=s=>p.locator(s)
 const target=(await register('ECHO','离页验证')).id
 await p.goto(url+'#live')
 await ready(p,'live')
 await q('select[name=assistant]').selectOption(target)
 await q('input[name=seconds]').fill('18')
 await q('#experiment button.primary').click()
 await q('#approveExperiment button.primary').click()
 await p.waitForFunction(()=>window.fakeTrack?.readyState==='live',null,{timeout:42000})
 const mic=p.url().split('#study/')[1]
 assert.ok(mic)
 await guard(p,false,/麦克风/)
 assert.equal(await p.evaluate(()=>fakeTrack.readyState),'live')
 await snapshot(p,'麦克风取消切换')
 await guard(p,true,/麦克风/,true)
 await p.waitForFunction(()=>fakeTrack.readyState==='ended'&&meters.every(c=>c===sourceContext||c.state==='closed'))
 console.log('离开麦克风任务',mic,await p.evaluate(()=>({track:fakeTrack.readyState,remaining:meters.filter(c=>c!==sourceContext&&c.state!=='closed').length})))
 await p.evaluate(()=>sourceContext.close())
 const finish=async id=>{
  const path='lab/jobs/'+id,active=j=>['QUEUED','RUNNING','STOPPING'].includes(j.status)
  if(active(await get(path)))await post(path+'/stop',{})
  await waitFor(path,j=>!active(j))
 }
 await finish(mic)
 const opener=await sample()
 const input={kind:'DUPLEX',title:'监听保护 '+seed,goal:'回声测试',customer:target,assistant:target,opener:opener.id,seconds:18}
 const {signature}=await post('lab/preview',input)
 const {id}=await post('lab/jobs',{input,requestId:randomUUID(),signature,budget:0,authorized:false},202)
 await waitFor('lab/jobs/'+id,j=>j.status==='RUNNING')
 await p.evaluate(id=>{location.hash='study/'+id},id)
 await q('[data-act=listenLive]').click()
 await p.waitForFunction(()=>meters.some(c=>c.state==='running'))
 await guard(p,false,/监听/,true)
 assert.equal(await p.evaluate(()=>meters.filter(c=>c.state==='running').length),1)
 await guard(p,true,/监听/)
 await p.waitForFunction(()=>meters.every(c=>c.state==='closed'))
 console.log('离开监听任务',id,'上下文',await p.evaluate(()=>meters.map(c=>c.state)),'后台状态',(await get('lab/jobs/'+id)).status)
 await finish(id)
 const name='标注离页 '+seed
 const form=trackForm(name);form.delete('peer')
 const entry=(await post('labels/tracks',form)).ids[0]
 await post('labels/prelabel',{engine:'basic',entries:[{id:entry,version:1}],requestId:randomUUID()})
 await waitFor('labels/prelabel?compact=true',d=>d.tasks.some(t=>t.annotation===entry&&t.state==='COMPLETED'))
 await p.evaluate(()=>{location.hash='labels'})
 await q('#labelQuery').fill(name)
 await q('[data-record="'+entry+'"]').check()
 await q('[data-act=reviewSelected]').click()
 const end=q('#guideForm [name=endMs]')
 const old=Number(await end.inputValue())
 await end.fill(String(old-10))
 await guard(p,false,/未保存/)
 assert.equal(await end.inputValue(),String(old-10))
 await snapshot(p,'标注取消切换')
 await guard(p,true,/未保存/,true)
 assert.equal((await get('labels/'+entry)).data.version,2)
 console.log('通过 合成麦克风、对练监听、未保存标注的工作页签离开与原件保护。')
}
isolated(exercise).catch(e=>{console.error(e);process.exitCode=1})
