const assert=require('node:assert/strict')

const posted=(url,resource)=>r=>r.url()===url+'api/media/'+resource&&r.request().method()==='POST'

// 以本次校验的响应和界面提交完成为准。场景详情也会请求预览，不计入编辑页操作。
async function previewScene({p,url,act,action,ready}){
 const [response]=await Promise.all([p.waitForResponse(posted(url,'preview')),act('preview')])
 assert.equal(response.status(),200)
 await ready(action('preview')+':enabled')
 await ready('#mrPreview .mr-stats')
 await ready(action('save')+':enabled')
}

async function saveScene(ui,snapshot){
 const {p,url,action,key,ready,snap}=ui
 const editor=p.url(),requests=[]
 const record=r=>{
  if(p.url()===editor&&r.method()==='POST'&&r.url().startsWith(url+'api/media/'))
   requests.push(r.url().slice((url+'api/media/').length))
 }
 p.on('request',record)
 try{
  await previewScene(ui)
  if(snapshot)await snap(snapshot,'#mrPreview .mr-stats')
  const [response]=await Promise.all([p.waitForResponse(posted(url,'scenes')),key('save')])
  assert.equal(response.status(),200)
  const scene=await response.json()
  await p.waitForURL('**/#validation/media/scene~'+scene.id)
  await ready(action('start'))
  assert.deepEqual(requests,['preview','scenes'])
  return scene
 }finally{p.off('request',record)}
}

module.exports={previewScene,saveScene}
