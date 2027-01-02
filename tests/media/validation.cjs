const assert=require('node:assert/strict')
const {browser}=require('./browser-tools.cjs')
const {previewScene,saveScene}=require('./scene-tools.cjs')

// 先确认请求已发出，再决定何时让浏览器收到结果。所有操作都发生在真实编辑页。
async function revalidate(ui,during){
 const {p,url,action,act,ready,q}=ui
 const endpoint=url+'api/media/preview'
 let release
 const gate=new Promise(resolve=>{release=resolve})
 await p.route(endpoint,async route=>{
  await gate
  await route.continue()
 },{times:1})
 try{
  await Promise.all([p.waitForRequest(endpoint),act('preview')])
  assert.ok(await q(action('preview')).isDisabled())
  assert.ok(await q(action('save')).isDisabled(),'复核期间旧计划不能保存')
  assert.ok(await q('#mrPreview').isHidden(),'复核期间不能沿用上次预览')
  await during()
 }finally{release()}
 await ready(action('preview')+':enabled')
}

async function check(ui){
 const {p,url,action,ready,q,fill,snap,artifact,errors,act}=ui
 const title=q('[name=title]'),save=q(action('save'))
 const posts=[]
 p.on('request',r=>{
  if(r.url()===url+'api/media/scenes'&&r.method()==='POST')posts.push(r.postDataJSON().title)
 })
 await p.goto(url+'#validation/media/template~three')
 await ready('#mrEditor')
 await previewScene(ui)
 assert.ok(await q('#mrPreview').evaluate(el=>document.activeElement===el),'未移动焦点时应定位校验结果')
 await revalidate(ui,()=>title.focus())
 assert.ok(await save.isEnabled())
 assert.ok(await title.evaluate(el=>el===document.activeElement),'迟到的校验不应抢回焦点')
 await snap('复核后保留输入焦点','#mrPreview .mr-stats')

 const name='保留新草稿 '+(await import('../support/instance.mjs')).seed
 await revalidate(ui,()=>fill('[name=title]',name))
 assert.ok(await save.isDisabled())
 assert.ok(await q('#mrPreview').isHidden())
 assert.equal(await title.inputValue(),name)
 assert.match(await q('[data-dirty]').innerText(),/草稿/)

 await previewScene(ui)
 const endpoint=url+'api/media/preview'
 await p.route(endpoint,r=>r.fulfill({status:422,json:{message:'受控校验失败'}}),{times:1})
 await act('preview')
 await ready('[data-message]:visible')
 assert.equal(await q('[data-message]').innerText(),'受控校验失败')
 assert.ok(await save.isDisabled())
 assert.ok(await q('#mrPreview').isHidden())
 assert.deepEqual(posts,[])
 assert.ok(errors.includes('422 media/preview'))
 const expected=errors.filter(x=>x==='422 media/preview'||x.includes('status of 422'))
 assert.deepEqual(errors,expected)
 errors.length=0
 const scene=await saveScene(ui)
 assert.deepEqual(posts,[name])
 await artifact('重新校验.json',{id:scene.id,posts,expected})
 console.log('PASS 重新校验、在途修改、焦点保护、校验失败和单次键盘保存')
}
browser(check,1366,768,'light').catch(e=>{console.error(e);process.exitCode=1})
