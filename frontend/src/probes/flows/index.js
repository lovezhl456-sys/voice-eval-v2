import {toast} from '../../ui.js'
import {openTab,mark,rename,persist,retarget} from '../../workspace/index.js'
import {btn,field,check,title,note,esc,code,post,sound,sec,idText,versionKey} from '../common.js'
import {timeline,projection,stepCard} from './timeline.js'
import {material,suggestions} from './materials.js'

const blank=()=>({flowId:null,baseRevision:0,title:'',observation:'',steps:[{gapMs:1000,text:'',clipId:''}],tailMs:1000})
function library(versions,drafts){
 return '<h2>流程库</h2><input type="search" aria-label="查找流程" placeholder="名称、版本、场景" data-library>'+
 '<div class="p-library" data-scroll>'+drafts.map((d,i)=>btn('draft:'+i,(d.draft.title||'未命名')+' · 草稿 r'+d.revision,'ghost')).join('')+
 versions.map((v,i)=>'<button data-p="version:'+i+'" data-search="'+esc(v.observation)+'"><b>'+esc(v.title)+'</b><small>v'+v.revision+
 ' · '+sec(v.frames*20)+(v.current?' · 当前':'')+'</small></button>').join('')+
 (!versions.length&&!drafts.length?'<p>可从已有录音或纯文字开始。</p>':'')+'</div>'
}
export const flows=ctx=>editor(ctx)
export async function editor(ctx){
 const {id,section,body,data,tab}=ctx
 const draftKey=id==='draft'?section:null
 const [versions,drafts,materials,studio]=await Promise.all([ctx.read('flows'),ctx.read('flows/drafts'),ctx.read('clips'),ctx.read('flows/studio')])
 if(!ctx.alive())return
 const clips=new Map(materials.map(c=>[c.id,c]))
 if(draftKey&&!data.form){
  const original=drafts.find(d=>d.id===draftKey)
  if(!original)throw Error('草稿已不可用')
  data.form=original.draft;data.draftId=original.id;data.draftRevision=original.revision
 }
 let base
 if(id&&!draftKey||data.form?.flowId){
  const target=id&&!draftKey?id:data.form.flowId
  const version=id&&!draftKey?section:data.form.baseRevision
  base=await ctx.read('flows/'+target+'/revisions/'+version)
  if(!ctx.alive())return
  if(!data.form)data.form={...base.manifest.draft,flowId:base.id,baseRevision:base.revision}
 }
 const f=data.form??=blank()
 let serial=0,preview=null,listened=false,activeUrl,audio,change=0
 const prior=base?.manifest.segments
 const latest=versions.find(v=>v.id===f.flowId&&v.current)
 const conflict=latest&&latest.revision!==f.baseRevision||draftKey&&drafts.some(s=>s.id===draftKey&&s.revision!==data.draftRevision)
 const newTitle=()=>f.title?(f.title+(f.baseRevision?' v'+f.baseRevision:' · 草稿')):'固定流程'
 function stop(){
  serial++
  if(audio){audio.onended=null;audio.pause();audio.removeAttribute('src');audio.load()}
  if(activeUrl)URL.revokeObjectURL(activeUrl)
  activeUrl=null
 }
 ctx.cleanup(stop)
 function update(){
  const t=timeline(f,clips,prior)
  body.querySelector('[data-projection]').innerHTML=projection(t)
  body.querySelectorAll('[data-step]').forEach((el,i)=>{
   const line=t.lines[i]
   const c=line.clip
   el.querySelector('[data-duration]').textContent=c?c.samples+' 点 · 补零 '+c.padding+' 点 · '+sec(c.frames*20)+' · '+c.source:'未绑定有效录音'
  })
  body.querySelector('[data-state]').textContent=tab.dirty?'未保存':data.draftId?'已保存草稿':f.baseRevision?'锁定 v'+f.baseRevision:'新草稿'
  body.querySelector('[data-release]').hidden=!preview
  const check=body.querySelector('[name=listened]')
  check.disabled=!listened
  if(!preview||!listened)check.checked=false
  body.querySelector('[data-p=publish]').disabled=!listened||!check.checked
  body.querySelector('[data-digest]').textContent=preview?'试听摘要 '+idText(preview.manifest.pcmHash)+' · '+preview.manifest.frames+' 帧'+(listened?' · 试听完毕':' · 完整试听后可确认'):''
  body.querySelector('[data-old]').hidden=!(f.flowId&&!tab.dirty&&!data.draftId)
 }
 function edited(full=false){
  change++;preview=null;listened=false;stop();ctx.dirty(true)
  if(full)render()
  else update()
 }
 ctx.changed=()=>edited(true)
 function render(){
  stop()
  rename(newTitle())
  body.innerHTML=title('固定流程','按接通后的相对时间编排主叫。修改停顿或录音会生成新版本。',btn('new:probeFlow','新建流程','secondary','add')+btn('clone','另存副本')+btn('save','保存草稿'))+
   '<div class="p-editor"><section class="panel pad">'+library(versions,drafts)+'</section>'+
   '<section class="panel pad"><div class="spread"><h2>主叫时间表</h2><small data-state></small></div>'+
   (conflict?note('另一个页签已保存新版。此页保留原稿，可查看新版后另存副本。','amber'):'')+
   '<details class="p-ai" '+(data.ai?'open':'')+'><summary>AI 辅助起草 · 仅设计时使用</summary><textarea name="goal" maxlength="800" placeholder="例如，询问能否改期，停顿两秒再补充三点以后">'+esc(data.goal)+'</textarea>'+
   (studio.enabled?check('consent','仅将上方描述发送给已配置的起草服务')+btn('suggest','预览建议'):'<p>未配置起草与合成服务。可手工填写、上传或复用已有录音。</p>')+'</details>'+
   field('title','流程名称',f.title,'maxlength="150" placeholder="例如　预约改期，先别提交"')+
   f.steps.map((s,i)=>stepCard(s,i,clips,f.steps.length)).join('')+
   '<div class="spread">'+btn('add','增加一段','secondary','add')+'<label class="p-gap">尾部留听 <input name="tailMs" type="number" step="20" min="0" value="'+esc(f.tailMs)+'"> ms</label></div>'+
   field('observation','观察说明（不控制执行）',f.observation,'maxlength="500"')+'</section>'+
   '<section class="panel pad p-follow"><h2>执行预览</h2><div data-projection></div><div class="buttons">'+btn('listen','试听完整主叫','secondary','play')+
   '<span data-old>'+btn('dial','用此版拨测','text','phone')+'</span></div><audio controls preload="metadata" aria-label="素材与主叫试听" hidden></audio>'+
   '<div data-release hidden><small data-digest></small>'+check('listened','我已试听并确认时间表和最终音轨')+btn('publish','锁定并保存版本','primary','check')+'</div><div data-conflict></div></section></div>'
  audio=body.querySelector('audio')
  if(!studio.enabled)for(const b of body.querySelectorAll('[data-p^="synthesize"]')){b.disabled=true;b.title='未配置合成服务'}
  body.querySelector('.p-ai').ontoggle=e=>{data.ai=e.target.open}
  const filter=body.querySelector('[data-library]')
  if(data.search){filter.value=data.search;filter.dispatchEvent(new Event('input',{bubbles:true}))}
  update()
 }
 body.oninput=e=>{
  const el=e.target
  if(el.hasAttribute('data-library')){
   data.search=el.value
   for(const b of body.querySelectorAll('.p-library button'))b.hidden=!(b.textContent+(b.dataset.search||'')).toLowerCase().includes(el.value.toLowerCase())
   return
  }
  if(el.name==='listened'){update();return}
  if(!el.name||el.type==='checkbox')return
  if(el.name==='goal'){data.goal=el.value;ctx.dirty(true);return}
  const row=el.closest('[data-step]')
  const item=row?f.steps[+row.dataset.step]:f
  if(el.name==='clipId'){
   item.clipId=el.value
   if(el.value){item.text=clips.get(el.value).text;row.querySelector('[name=text]').value=item.text}
  }else{
   item[el.name]=el.type==='number'?el.value===''?null:Number(el.value):el.value
   if(el.name==='text'&&item.clipId){
    item.clipId='';row.querySelector('[name=clipId]').value=''
   }
  }
  edited()
 }
 async function play(path,payload,isPreview){
  stop()
  const key=serial
  const blob=await sound(path,ctx.signal,payload)
  if(key!==serial||!ctx.alive())return
  activeUrl=URL.createObjectURL(blob)
  audio.hidden=false;audio.src=activeUrl
  if(isPreview)audio.onended=()=>{
   if(!ctx.alive()||key!==serial)return
   const ranges=audio.played
   listened=ranges.length===1&&ranges.start(0)<.01&&ranges.end(0)>=audio.duration-.01
   if(!listened)ctx.notify('试听跳过了部分音频，请从头完整试听后再确认。')
   update()
  }
  await audio.play()
 }
 ctx.preset=()=>({flow:f.flowId+'/'+f.baseRevision})
 function attach(c,i){clips.set(c.id,c);f.steps[i].clipId=c.id;f.steps[i].text=c.text;edited(true)}
 ctx.action=async(a,arg)=>{
  const i=+arg,step=f.steps[i]
  if(a==='version')return openTab('probeFlow/'+versionKey(versions[i]))
  if(a==='draft')return openTab('probeFlow/draft/'+drafts[i].id)
  if(a==='clone')return openTab('probeFlow',{fresh:true,dirty:true,data:{form:{...structuredClone(f),flowId:null,baseRevision:0,title:f.title+' · 副本'}}})
  if(a==='suggest')return suggestions(ctx)
  if(a==='add'){if(f.steps.length>=32)throw Error('每份流程最多 32 段');f.steps.push({gapMs:1000,clipId:'',text:''});edited(true);return}
  if(a==='remove'){f.steps.splice(i,1);edited(true);return}
  if(['up','down'].includes(a)){
   const to=i+(a==='up'?-1:1)
   if(to>=0&&to<f.steps.length){f.steps.splice(i,1);f.steps.splice(to,0,step);edited(true)}return
  }
  if(['upload','reuse','synthesize'].includes(a))return material(ctx,a,i,attach)
  if(a==='play'){
   if(!step?.clipId)throw Error('请先选择与本句匹配的录音')
   return play('clips/'+step.clipId)
  }
  const generation=change
  if(a==='listen'){
   preview=null;listened=false;update()
   const result=await post('flows/preview',f)
   if(!ctx.alive()||generation!==change)return
   await play('flows/listen',f,true)
   if(!ctx.alive()||generation!==change)return
   preview=result;update();return
  }
  if(a==='save'||a==='publish'){
   let saved
   try{
    if(a==='save')saved=await post('flows/drafts',{id:data.draftId,revision:data.draftRevision||0,draft:f})
    else{
     if(!preview||!listened||!body.querySelector('[name=listened]').checked)throw Error('请先试听并确认当前完整音轨')
     saved=await post('flows/publish',{draft:f,digest:preview.digest,listened:true})
    }
   }catch(error){
    if(ctx.alive()&&error.status===409){
     const other=(await ctx.read('flows')).find(v=>v.id===f.flowId&&v.current)
     if(ctx.alive())body.querySelector('[data-conflict]').innerHTML=note(error.message,'amber')+
       (other?'<p>本页 v'+f.baseRevision+' · 最新 v'+other.revision+' · '+esc(other.title)+' · '+sec(other.frames*20)+'</p>'+btn('go:probeFlow/'+versionKey(other),'查看新版'):'')+btn('clone','另存副本')
    }
    throw error
   }
   if(a==='save'){
    data.draftId=saved.id;data.draftRevision=saved.revision
    retarget('probeFlow/draft/'+saved.id,tab)
   }else if(generation===change){
    tab.data={};retarget('probeFlow/'+versionKey(saved),tab)
   }
   if(generation===change)mark(false,tab)
   persist()
   toast(a==='save'?'已保存草稿':'已锁定 v'+saved.revision)
   if(ctx.alive()&&generation===change)window.dispatchEvent(new Event('hashchange'))
  }
 }
 render()
}
