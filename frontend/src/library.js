import {beginEdit} from './planning/editor.js'
import {presets,lookup,sampleIndex} from './planning/catalog.js'
import {restrictions} from './planning/changes.js'
import {watchDraft} from './planning/handoff.js'
import {switchPreset} from './plan.js'
import {showSources} from './labeling/cases.js'
import {openBatch} from './catalog/bulk.js'
import {resumePath} from './shared/drafts.js'
import {toolsFor} from './catalog/sets.js'
import {pcmFile} from './shared/sound.js'
import {app,$,main,modal,actions,esc,title,link,button,empty,chip,rows,modes,options,dialog,fail,toast,go,api,busy,player} from './ui.js'

const pageSize=40
let query='',filter='',chosenOnly=false,position=0,page=0,editor
function firstPage(){page=0;position=0}
export function clearLibrary(){query='';filter='';chosenOnly=false;firstPage()}
export function library(open,back){
 const resume=open==='import'&&resumePath(back)
 if(open&&!resume)history.replaceState(null,'','#library')
 clearLibrary()
 editor=beginEdit()
 const view=history.state?.choiceView
 if(view){
  chosenOnly=view.only
  filter=view.filter
  page=view.page
 }
 render()
 if(open==='batch')openBatch()
 if(open==='import')actions.import(resume)
 if(app.locateSample){
  const id=app.locateSample
  app.locateSample=null
  requestAnimationFrame(()=>{if($('#samples'))locate(id)})
 }
}
function render(){
 const menu=presets()
 main.innerHTML=title('用例库','筛选、翻页和勾选只改变暂选。选择“只看已选”可核对顺序。',button('batchImport','批量导入','library')+button('import','导入录音','upload','primary'))+
 restrictions(editor.base)+
 (menu.length?'<div class="preset"><b>快捷选题</b>'+menu.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':'')+
 (app.samples.length||editor.ids.length||editor.exists?'<section class="panel pick-panel"><div class="panelHead"><div class="buttons"><input type="search" id="search" aria-label="搜索录音" placeholder="搜索录音标题或原题号" value="'+esc(query)+'"><select id="kind" aria-label="筛选方式">'+options({'':'所有方式',...Object.fromEntries(Object.entries(modes).filter(([k])=>!['LIVE','DEMO'].includes(k)))},filter)+'</select>'+button('picked','只看已选')+'</div><span id="found"></span></div><div id="samples"></div></section><div class="sticky" id="selection"></div>':
 empty('用一段客户录音开始','支持单轮、多轮、插话、附和和静默观察。导入后即可选择系统。',button('import','导入 WAV','upload','primary')))
 if($('#samples')){
  $('#search').oninput=e=>{query=e.target.value;firstPage();draw()}
  $('#kind').onchange=e=>{filter=e.target.value;firstPage();draw()}
  $('#samples').addEventListener('focusin',e=>reveal(e.target))
  draw()
 }
}
function visible(){
 const term=query.trim().toLowerCase()
 const list=chosenOnly?lookup(editor.ids):app.samples
 if(!term&&!filter)return list
 return list.filter(s=>(!filter||s.mode===filter)&&
 (/^#\d+$/.test(term)?String(s.originalNo)===term.slice(1):s.title.toLowerCase().includes(term)||String(s.originalNo??'')===term))
}
function reveal(control){
 const area=$('.listScroll')
 if(!area||!control?.isConnected||!area.contains(control))return
 const top=area.querySelector('th').getBoundingClientRect().bottom+6
 const bottom=area.getBoundingClientRect().bottom-6
 const rect=control.getBoundingClientRect()
 if(rect.top<top)area.scrollTop-=top-rect.top
 else if(rect.bottom>bottom)area.scrollTop+=rect.bottom-bottom
 position=area.scrollTop
 const bounds=control.getBoundingClientRect()
 const last=$('#selection').getBoundingClientRect().top-12
 if(bounds.bottom>last)window.scrollBy(0,bounds.bottom-last)
 else if(bounds.top<$('#workTabs').offsetHeight+8)window.scrollBy(0,bounds.top-$('#workTabs').offsetHeight-8)
}
function focus(control){
 if(!control)return
 control.focus({preventScroll:true})
 if(!control.closest('#samples'))control.scrollIntoView({block:'nearest'})
}
function sequence(s,order){
 if(!chosenOnly)return ''
 const i=order.get(s.id)
 const move=(d,word,disabled)=>`<button type="button" class="text" data-act="shiftPick:${d}" aria-label="将第 ${i+1} 题${word}" ${disabled?'disabled':''}>${word}</button>`
 return `<td class="pick-order"><b>${i+1}</b>${query||filter?'':move('up','上移',!i)+move('down','下移',i===order.size-1)}</td>`
}
function draw(){
 const list=visible()
 const pages=Math.ceil(list.length/pageSize)
 page=Math.min(page,Math.max(0,pages-1))
 // 只保留列表方式和页码。搜索词可能包含私密内容，重开后不复写。
 const choiceView={only:chosenOnly,filter,page:query?0:page}
 const view=history.state?.choiceView
 if(view?.only!==chosenOnly||view.filter!==filter||view.page!==choiceView.page)
  history.replaceState({...history.state,choiceView},'')
 const start=page*pageSize,chunk=list.slice(start,start+pageSize)
 const order=new Map(editor.ids.map((id,i)=>[id,i]))
 const toggle=$('[data-act=picked]')
 toggle.textContent=chosenOnly?'显示全部':'只看已选'
 toggle.setAttribute('aria-pressed',chosenOnly)
 $('#found').innerHTML='<span role="status">共 '+list.length+' 题'+(pages>1?' · 第 '+(page+1)+' / '+pages+' 页':'')+'</span>'+
  (pages>1?'<div class="buttons">'+(page?button('samplePage:prev','上一页',null,'text'):'')+
    (page+1<pages?button('samplePage:next','下一页',null,'text'):'')+'</div>':'')
 const header=['选择',...(chosenOnly?['评测顺序']:[]),'录音与原题号','方式','时长','原声']
 $('#samples').innerHTML=list.length?rows(header,chunk.map(s=>'<tr data-sample="'+s.id+'"><td><input aria-label="选择 '+esc(s.title)+'" type="checkbox" value="'+s.id+'" '+(order.has(s.id)?'checked':'')+'></td>'+sequence(s,order)+'<td class="name">'+(s.originalNo?chip('#'+s.originalNo):'')+esc(s.title)+(s.fromLabel&&app.admin?button('labelSource:'+s.id,'回查标注','ear','text'):'')+'</td><td>'+modes[s.mode]+'</td><td class="num">'+(s.spec.durationMs/1000).toFixed(2)+' s</td><td>'+s.spec.clips.map((h,i)=>player(h,s.title+' 第'+(i+1)+'段')).join('')+'</td></tr>').join(''),'listScroll'):
 empty('没有找到匹配录音','可清空筛选，暂选不会丢失。',button('clearSearch','清空筛选'))
 const scroller=$('.listScroll')
 if(scroller){
  // 新表格默认从首行开始。此时强制写 scrollTop 会在底栏和页面布局就绪前提前排版。
  if(position)scroller.scrollTop=position
  scroller.onscroll=()=>{if(scroller.isConnected)position=scroller.scrollTop}
 }
 $('#samples').onchange=e=>{
  const control=e.target
  if(control.type!=='checkbox')return
  const {value,checked}=control
  try{editor.change(checked?[...editor.ids,value]:editor.ids.filter(x=>x!==value))}
  catch(error){control.checked=!checked;fail(error);return}
  if(!chosenOnly){selection(list);return}
  const i=list.findIndex(s=>s.id===value)
  const next=Math.min(i,list.length-2)
  const nextPage=Math.max(0,Math.floor(next/pageSize))
  if(page!==nextPage)position=0
  page=nextPage
  draw()
  focus(document.querySelectorAll('#samples tbody input')[next%pageSize]||toggle)
 }
 selection(list)
}
function selection(list){
 const current=new Set(editor.ids)
 const index=sampleIndex()
 const missing=editor.ids.filter(id=>!index.has(id))
 $('#selection').innerHTML=editor.summary(list.reduce((n,s)=>n+Number(!current.has(s.id)),0))+
  (missing.length&&!editor.stale()?button('dropLostSamples','从暂选移除 '+missing.length+' 道失效题',null,'text'):'')
}
function locate(id){
 clearLibrary()
 $('#search').value='';$('#kind').value=''
 const i=app.samples.findIndex(s=>s.id===id)
 if(i<0){toast('该用例目前不可用，请重新核对。');return}
 page=Math.floor(i/pageSize)
 draw()
 const row=document.querySelectorAll('#samples tbody tr')[i%pageSize]
 row.classList.add('pick-located')
 focus(row.querySelector('input'))
}
actions.shiftPick=(direction,button)=>{
 const ids=[...editor.ids],id=button.closest('[data-sample]').dataset.sample
 const i=ids.indexOf(id),target=i+(direction==='up'?-1:1)
 if(i<0||target<0||target>=ids.length)return
 ids.splice(i,1);ids.splice(target,0,id)
 editor.change(ids)
 if(page!==Math.floor(target/pageSize))position=0
 page=Math.floor(target/pageSize)
 draw()
 const row=document.querySelectorAll('#samples tbody tr')[target%pageSize]
 focus(row.querySelector('[data-act="shiftPick:'+direction+'"]:enabled')||row.querySelector('input'))
}
actions.samplePage=direction=>{
 page=Math.max(0,page+(direction==='next'?1:-1))
 position=0;draw()
 $('#found').scrollIntoView({block:'nearest'})
 focus($('#samples tbody input'))
}
actions.clearSearch=()=>{clearLibrary();render();focus($('#search'))}
actions.picked=()=>{chosenOnly=!chosenOnly;firstPage();draw();focus($('#samples tbody input')||$('#search'))}
actions.pickAll=()=>{
 const ids=[...new Set([...editor.ids,...visible().map(s=>s.id)])]
 if(ids.length!==editor.ids.length)editor.change(ids)
 draw();focus($('[data-act=pickAll]'))
}
actions.labelSource=id=>showSources(id)
actions.clearPick=()=>{editor.change([]);chosenOnly=false;firstPage();draw();focus($('[data-act=clearPick]'))}
actions.dropLostSamples=()=>{editor.change(editor.ids.filter(id=>sampleIndex().has(id)));draw();focus($('#search'))}
actions.restartPick=()=>{editor.discard();editor=beginEdit(true);actions.clearSearch()}
actions.checkSource=()=>editor.compareSource()
actions.checkPick=()=>editor.check(locate)
actions.cancelPick=()=>editor.back()
actions.evaluate=()=>editor.apply(locate)
actions.use=id=>{
 const group=presets().find(s=>s.id===id)
 if(!group)throw Error('题组已不可用，请重新核对。')
 if(!location.hash.startsWith('#library'))return switchPreset(group)
 editor.change([...group.samples],id)
 clearLibrary();chosenOnly=true;render()
 focus($('#samples tbody input'))
}
actions.import=resume=>{
 dialog('导入录音','<form id="file"><label>评测方式<select name="mode">'+options({SINGLE:'单轮录音',MULTI:'多轮对话',BARGE:'中途插话',BACKCHANNEL:'简短附和',HOLD:'应保持沉默'})+'</select></label>'+
 '<label>客户录音<input required autofocus type="file" name="files" accept="audio/*"></label><div id="second"></div><p class="small">WAV、MP3、M4A 等浏览器可解码格式 · 每题最多 120 秒</p>'+
 '<label>标题<input name="title" maxlength="160" required></label><label>预期末轮回答包含（选填）<input name="expected" maxlength="400" placeholder="只用于文本判分，不会发送给被测系统"></label>'+
 '<label>给被测系统的指令（选填）<textarea maxlength="1000" name="instruction" rows="2" placeholder="仅支持指令的连接才会收到"></textarea></label>'+
 '<div class="buttons end"><button class="primary">保存并选中</button></div></form>')
 const form=$('#file'),current=watchDraft()
 if(resume){
  form.elements.mode.disabled=true
  form.querySelector('.primary').textContent='保存并返回对练'
  modal.addEventListener('close',()=>{if(location.hash.startsWith('#library/import/'))go(resume)},{once:true})
 }
 form.elements.mode.onchange=()=>{
  const m=form.elements.mode.value
  $('#second').innerHTML=['SINGLE','HOLD'].includes(m)?'':'<label>第二段客户录音<input type="file" required name="files" accept="audio/*"></label><label>助手'+(m==='MULTI'?'结束':'开始')+'后间隔（毫秒）<input type="number" min="0" max="15000" name="afterMs" value="500" required></label>'+(m==='MULTI'?'<label>后续轮次（可多选，按文件顺序）<input type="file" multiple name="extra" accept="audio/*"></label><label>逐轮预期（选填，每段一行）<textarea name="expectations" placeholder="填写后请留空下方末轮预期"></textarea></label>':'')
 }
 form.querySelector('input[type=file]').onchange=e=>{if(!form.elements.title.value)form.elements.title.value=e.target.files[0]?.name.replace(/\.wav$/i,'')||''}
 form.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   const body=new FormData(form)
   if(resume)body.set('mode','SINGLE')
   const files=[...body.getAll('files'),...body.getAll('extra')].filter(f=>f.size)
   body.delete('extra');body.delete('files')
   for(const f of files)body.append('files',/\.wav$/i.test(f.name)?f:await pcmFile(f))
   const s=await api('samples',body)
   if(!current()||!form.isConnected||!modal.open)return
   app.samples=[s,...app.samples.filter(x=>x.id!==s.id)]
   if(resume){app.opener={route:resume,id:s.id};modal.close();return}
   if(!editor.ids.includes(s.id)&&editor.ids.length>=400){
    modal.close();clearLibrary();render();toast('已入库。本次已选满 400 题，未追加到评测。');return
   }
   if(!editor.ids.includes(s.id))editor.change([...editor.ids,s.id])
   modal.close();clearLibrary();render();toast('已暂选「'+s.title+'」')
  })
 }
}
export function setDialog(ids,source='',suggest='我的回归集'){
 const samples=[...new Set(ids)]
 dialog('保存回归集','<form id="setForm"><p>保留 '+samples.length+' 题的录音、时序和输入指纹。</p><label>名称<input autofocus required maxlength="100" value="'+esc(suggest)+'" name="name"></label><div class="buttons end"><button class="primary">保存回归集</button></div></form>')
 $('#setForm').onsubmit=e=>{
  e.preventDefault();const name=e.currentTarget.elements.name.value
  busy(e.submitter,async()=>{
   await api('sets',{name,samples,source})
   modal.close();go('sets')
  })
 }
}
actions.saveSet=()=>setDialog(editor.ids)
export function sets(){
 const groups=app.sets.filter(g=>g.source!=='BENCH')
 main.innerHTML=title('回归集','从录音或退步项固定一组输入，之后可以重复使用。',button('holdout','中文留出组')+link('library','选择录音','library','primary'))+
 (groups.length?'<div class="grid">'+groups.map(g=>{
 const ready=g.samples.every(id=>sampleIndex().has(id))
 return '<section class="panel pad"><h2>'+esc(g.name)+'</h2><p>'+g.samples.length+' 道题 · '+(ready?'固定录音':'示例或未启用的基准')+'</p><div class="buttons">'+
 toolsFor(g)+(ready&&!g.paused?button('use:'+g.id,'新建评测','repeat','primary'):'')+(g.source?link('report/'+g.source,'来源报告'):'')+(!ready&&g.source&&!g.paused?button('demo:'+g.source,'示例修复验证'):'')+'</div></section>'}).join('')+'</div>':
 empty('还没有回归集','在报告中选“将退步项存为回归集”，也可以从用例库手动选题。',link('library','前往用例库','library')))
}
