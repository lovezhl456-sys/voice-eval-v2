import {replaceSet} from './planning/selection-change.js'
import {showSources} from './labeling/cases.js'
import {openBatch} from './catalog/bulk.js'
import {resumePath} from './shared/drafts.js'
import {toolsFor} from './catalog/sets.js'
import {pcmFile} from './shared/sound.js'
import {app,$,main,modal,actions,esc,title,link,button,empty,chip,rows,modes,options,dialog,fail,toast,go,save,reset,draft,api,busy,player} from './ui.js'

const pageSize=40
let query='',filter='',chosenOnly=false,position=0,quick=null,page=0
function lookup(ids){
 const index=new Map(app.samples.map(s=>[s.id,s]))
 return ids.map(id=>index.get(id)).filter(Boolean)
}
export function selected(){return lookup(draft.samples)}
function firstPage(){page=0;position=0}
function releasePlan(){
 if(!draft.basis&&!draft.selection)return
 draft.basis='';draft.basisSlot='';delete draft.selection
 draft.targets=[];app.previousTargets=null
 toast('已改为新的选题，请重新选择系统')
}
export function library(open,back){
 const real=new Set(app.samples.map(x=>x.id))
 const unavailable=draft.samples.filter(id=>!real.has(id))
 if(unavailable.length)toast('有 '+unavailable.length+' 道原题已不可用。保留原清单，请换题或清空后重选。')
 const menu=app.sets.filter(g=>!g.paused&&g.samples.every(id=>real.has(id)))
 main.innerHTML=title('用例库','同一录音和评测条件会复用同一条用例。',button('batchImport','批量导入','library')+button('import','导入录音','upload','primary'))+
 (menu.length?'<div class="preset"><b>快捷选题</b>'+menu.map(g=>button('use:'+g.id,g.name+' · '+g.samples.length+' 题')).join('')+'</div>':'')+
 (app.samples.length?'<section class="panel"><div class="panelHead"><div class="buttons"><input type="search" id="search" aria-label="搜索录音" placeholder="搜索录音标题或原题号" value="'+esc(query)+'"><select id="kind" aria-label="筛选方式">'+options({'':'所有方式',...Object.fromEntries(Object.entries(modes).filter(([k])=>!['LIVE','DEMO'].includes(k)))},filter)+'</select>'+button('picked',chosenOnly||quick?'显示全部':'只看已选',null,chosenOnly?'selected':'ghost')+'</div><span id="found"></span></div><div id="samples"></div></section><div class="sticky" id="selection"></div>':
 empty('用一段客户录音开始','支持单轮、多轮、插话、附和和静默观察。导入后即可选择系统。',button('import','导入 WAV','upload','primary')))
 if(app.samples.length){
  $('#search').oninput=e=>{query=e.target.value;firstPage();draw()}
  $('#kind').onchange=e=>{filter=e.target.value;firstPage();draw()}
  draw()
 }
 if(open==='batch'){history.replaceState(null,'','#library');openBatch()}
 if(open==='import'){
  const resume=resumePath(back)
  if(!resume)history.replaceState(null,'','#library')
  actions.import(resume)
 }
}
function visible(){
 const term=query.trim().toLowerCase()
 const list=quick?lookup(quick):app.samples
 return list.filter(s=>(!filter||s.mode===filter)&&(!chosenOnly||draft.samples.includes(s.id))&&
 (/^#\d+$/.test(term)?String(s.originalNo)===term.slice(1):s.title.toLowerCase().includes(term)||String(s.originalNo??'')===term))
}
function draw(){
 const list=visible()
 const pages=Math.ceil(list.length/pageSize)
 page=Math.min(page,Math.max(0,pages-1))
 const start=page*pageSize
 const chunk=list.slice(start,start+pageSize)
 const picked=new Set(draft.samples)
 $('#found').innerHTML='<span role="status">共 '+list.length+' 题'+(pages>1?' · 第 '+(page+1)+' / '+pages+' 页':'')+'</span>'+
  (pages>1?'<div class="buttons">'+(page?button('samplePage:prev','上一页',null,'text'):'')+
    (page+1<pages?button('samplePage:next','下一页',null,'text'):'')+'</div>':'')
 $('#samples').innerHTML=list.length?rows(['选择','录音与原题号','方式','时长','原声'],chunk.map(s=>'<tr data-sample="'+s.id+'"><td><input aria-label="选择 '+esc(s.title)+'" type="checkbox" value="'+s.id+'" '+(picked.has(s.id)?'checked':'')+'></td><td class="name">'+(s.originalNo?chip('#'+s.originalNo):'')+esc(s.title)+(s.fromLabel&&app.admin?button('labelSource:'+s.id,'回查标注','ear','text'):'')+'</td><td>'+modes[s.mode]+'</td><td class="num">'+(s.spec.durationMs/1000).toFixed(2)+' s</td><td>'+s.spec.clips.map((h,i)=>player(h,s.title+' 第'+(i+1)+'段')).join('')+'</td></tr>').join(''),'listScroll'):
 empty('没有找到匹配录音','可清空筛选，已选录音不会丢失。',button('clearSearch','清空筛选'))
 const scroller=$('.listScroll')
 if(scroller){scroller.scrollTop=position;scroller.onscroll=()=>position=scroller.scrollTop}
 $('#samples').onchange=e=>{
  if(e.target.type!=='checkbox')return
  const {value,checked}=e.target
  if(checked&&draft.samples.length>=400){e.target.checked=false;toast('一次最多 400 题，请分批选择');return}
  if(checked)draft.samples.push(value);else draft.samples=draft.samples.filter(x=>x!==value)
  releasePlan()
  save()
  if(chosenOnly){
   const i=chunk.findIndex(s=>s.id===value)
   draw()
   const boxes=document.querySelectorAll('#samples tbody input')
   const next=boxes[Math.min(i,boxes.length-1)]||$('button[data-act="picked"]')
   next?.focus({preventScroll:true})
  }else selection()
 }
 selection()
}
function selection(){
 const n=draft.samples.length
 $('#selection').innerHTML='<div class="buttons"><strong>已选 '+n+' 题</strong>'+button('pickAll','全选筛选结果',null,'text')+button('clearPick','清空',null,'text')+'</div><div class="buttons">'+(n?button('saveSet','保存为题集','sets')+button('evaluate','评测已选','arrow','primary'):'<button class="primary" disabled>评测已选</button>')+'</div>'
}
actions.samplePage=direction=>{
 page=Math.max(0,page+(direction==='next'?1:-1))
 position=0;draw()
 const first=$('#samples tbody input')
 if(first){first.focus({preventScroll:true});$('#found').scrollIntoView({block:'nearest'})}
}
export function clearLibrary(){query='';filter='';chosenOnly=false;quick=null;firstPage()}
actions.clearSearch=()=>{clearLibrary();library();$('#search')?.focus()}
actions.picked=()=>{chosenOnly=quick?false:!chosenOnly;quick=null;firstPage();library()}
actions.pickAll=()=>{
 const ids=[...new Set([...draft.samples,...visible().map(s=>s.id)])]
 if(ids.length>400){toast('合计 '+ids.length+' 题，一次最多 400 题。请缩小筛选范围。');return}
 if(ids.length!==draft.samples.length)releasePlan()
 draft.samples=ids;save();draw()
}
actions.labelSource=id=>showSources(id)
actions.clearPick=()=>{releasePlan();draft.samples=[];chosenOnly=false;quick=null;firstPage();save();library()}
actions.evaluate=()=>{if(draft.mode==='INBOUND')draft.mode='DIRECT';save();go('new')}
actions.use=id=>{
 const g=app.sets.find(s=>s.id===id)
 const next=replaceSet(draft,g,app.samples,app.sets)
 const previous={samples:draft.samples,targets:draft.targets,mode:draft.mode,repeats:draft.repeats}
 const special=draft.basis||draft.selection||draft.mode==='INBOUND'
 if(special&&!confirm('当前为基线复测、补跑或接听计划。换题将另建固定评测，不沿用原投递、版本、预算和授权。继续吗？'))return
 reset(next)
 if(!special)app.previousSet=previous
 clearLibrary()
 if(location.hash==='#library'){quick=[...g.samples];library()}else go('new')
}
actions.import=resume=>{
 dialog('导入录音','<form id="file"><label>评测方式<select name="mode">'+options({SINGLE:'单轮录音',MULTI:'多轮对话',BARGE:'中途插话',BACKCHANNEL:'简短附和',HOLD:'应保持沉默'})+'</select></label>'+
 '<label>客户录音<input required autofocus type="file" name="files" accept="audio/*"></label><div id="second"></div><p class="small">WAV、MP3、M4A 等浏览器可解码格式 · 每题最多 120 秒</p>'+
 '<label>标题<input name="title" maxlength="160" required></label><label>预期末轮回答包含（选填）<input name="expected" maxlength="400" placeholder="只用于文本判分，不会发送给被测系统"></label>'+
 '<label>给被测系统的指令（选填）<textarea maxlength="1000" name="instruction" rows="2" placeholder="仅支持指令的连接才会收到"></textarea></label>'+
 '<div class="buttons end"><button class="primary">保存并选中</button></div></form>')
 const form=$('#file')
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
   app.samples=[s,...app.samples.filter(x=>x.id!==s.id)]
   if(resume){app.opener={route:resume,id:s.id};modal.close();return}
   if(!draft.samples.includes(s.id)&&draft.samples.length>=400){
    modal.close();clearLibrary();library();toast('已入库。本次已选满 400 题，未追加到评测。');return
   }
   releasePlan()
   draft.samples=[...new Set([...draft.samples,s.id])];save()
   modal.close();clearLibrary();library();toast('已选中「'+s.title+'」')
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
actions.saveSet=()=>setDialog(draft.samples)
export function sets(){
 const groups=app.sets.filter(g=>g.source!=='BENCH')
 main.innerHTML=title('回归集','从录音或退步项固定一组输入，之后可以重复使用。',button('holdout','中文留出组')+link('library','选择录音','library','primary'))+
 (groups.length?'<div class="grid">'+groups.map(g=>{
 const ready=g.samples.every(id=>app.samples.some(s=>s.id===id))
 return '<section class="panel pad"><h2>'+esc(g.name)+'</h2><p>'+g.samples.length+' 道题 · '+(ready?'固定录音':'示例或未启用的基准')+'</p><div class="buttons">'+
 toolsFor(g)+(ready&&!g.paused?button('use:'+g.id,'新建评测','repeat','primary'):'')+(g.source?link('report/'+g.source,'来源报告'):'')+(!ready&&g.source&&!g.paused?button('demo:'+g.source,'示例修复验证'):'')+'</div></section>'}).join('')+'</div>':
 empty('还没有回归集','在报告中选“将退步项存为回归集”，也可以从用例库手动选题。',link('library','前往用例库','library')))
}
