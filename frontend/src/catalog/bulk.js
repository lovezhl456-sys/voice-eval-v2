import {loadDraft,confirmReplacement} from '../planning/handoff.js'
import {actions,app,api,dialog,modal,esc,go,toast,chip} from '../ui.js'
import {pcmFile} from '../shared/sound.js'
import {download} from '../shared/export.js'
import {columns,keyOf,parseManifest} from './manifest.js'

function item(file){
 return {file,key:keyOf(file.name),title:file.name.replace(/\.[^.]+$/,'').slice(0,160),
  expected:'',instruction:'',status:'待导入',error:'',id:''}
}

export function openBatch(){
 dialog('批量导入录音',`<div id="bulkUpload">
  <p>每个文件建立一个单轮用例，可选多条 WAV、MP3 或 M4A。单条最长 120 秒，一次最多 400 题。录音只上传至当前工作台。</p>
  <fieldset id="bulkFields">
   <label class="dropArea"><span id="uploadCount">选择录音或拖到此处</span><input name="clips" aria-label="添加单轮录音" type="file" multiple accept="audio/*,.wav,.mp3,.m4a"></label>
   <details><summary>按文件名匹配预期回答（选填）</summary>
    <div class="spread"><label class="dropArea sheetFile"><span id="manifestName">导入 UTF-8 清单</span><input type="file" aria-label="选择 UTF-8 清单" name="sheet" accept=".csv,.tsv,.txt"></label>
    <button type="button" id="exportSheet">下载模板</button></div>
    <label>或粘贴表格，列顺序为文件名、预期回答、标题、指令
    <textarea name="manifest" rows="3" placeholder="文件名　预期回答　标题　指令"></textarea></label>
    <button id="useSheet">匹配清单</button><p class="small">第一列包含扩展名。标题与指令可省略。回答只用于评分，指令会传入支持它的系统。</p>
   </details>
   <div id="fileList"></div>
  </fieldset>
  <div class="bulkActions"><p id="bulkInfo" class="hint" role="status"></p>
  <div class="buttons end"><button id="haltUpload" hidden>完成当前文件后停止</button>
   <button id="uploadBatch" class="primary" disabled>开始导入</button>
   <button id="useBatch" class="primary" hidden>用已导入项评测</button></div></div>
  </div>`,'listen')
 const host=modal.querySelector('#bulkUpload')
 const get=s=>host.querySelector(s)
 const files=get('[name=clips]'),sheet=get('[name=sheet]'),manifest=get('[name=manifest]')
 const start=get('#uploadBatch'),use=get('#useBatch'),halt=get('#haltUpload'),info=get('#bulkInfo')
 let items=[],working=false,stopped=false,manifestChanged=false,objectUrl,sheetRevision=0
 const close=modal.querySelector('[data-act=close]')
 const existing=new Map(app.samples.map(s=>[s.id,s.title]))
 const selected=()=>[...new Set(items.map(e=>e.id).filter(Boolean))]
 const error=msg=>{info.textContent=msg;info.classList.add('warn')}
 function summary(){
  const done=items.filter(e=>e.id).length
  const failures=items.filter(e=>e.error).length
  const matched=items.filter(e=>e.expected.trim()).length
  const waiting=items.length-done
  get('#uploadCount').textContent=items.length?'已选 '+items.length+' 个文件 · 点击或拖入以继续添加':'选择录音或拖到此处'
  info.classList.remove('warn')
  const progress=done||failures||working||stopped?
   `导入成功 ${done} / ${items.length} · ${selected().length} 道不同用例 · ${failures} 条失败`:
   `待导入 ${items.length} 个文件`
  info.textContent=items.length?progress+' · '+matched+' 条有预期'+
   (manifestChanged?'。清单尚未应用，请先匹配或清空。':stopped?'。已停止，成功项保留。':''):'请先选择录音，可分多次添加。'
  start.disabled=!waiting||working||manifestChanged
  start.hidden=!!items.length&&!waiting
  start.textContent=working?'导入中…':failures===waiting&&failures?'重试失败项':done?'继续导入':'开始导入'
  use.hidden=!done||working
  use.textContent='用已导入的 '+selected().length+' 题评测'
  halt.hidden=!working
  get('#bulkFields').disabled=working
  close.disabled=working
 }
 function state(row){
  if(row.error)return chip('失败','red')+'<p class="small">'+esc(row.error)+'</p>'
  return chip(row.status,row.id?'green':'')+(row.existing?'<p>沿用 '+esc(row.existing)+'</p>':'')
 }
 function draw(){
  get('#fileList').innerHTML=items.length?`<div class="batchList">${items.map((row,i)=>`<section data-pos="${i}">
   <div class="spread"><b>${i+1}　${esc(row.file.name)}</b><div class="buttons"><button class="text" data-preview>试听</button>
    ${row.id?'':'<button class="text" data-remove>移除</button>'}</div></div>
   <div class="batchFields">
    <label>标题<input data-value="title" maxlength="160" value="${esc(row.title)}" ${row.id?'disabled':''}></label>
    <label>预期回答<textarea data-value="expected" maxlength="400" rows="1" ${row.id?'disabled':''}>${esc(row.expected)}</textarea></label>
    <div data-state>${state(row)}</div></div>
   ${row.instruction?'<details><summary>查看本题指令</summary><p>'+esc(row.instruction)+'</p></details>':''}
  </section>`).join('')}</div><audio controls hidden></audio>`:''
  summary()
 }
 function add(list){
  if(working)return
  const next=[...items]
  const names=new Set()
  for(const file of list){
   const row=item(file)
   if(names.has(row.key)){error('文件同名，请先重命名再导入。');return}
   names.add(row.key)
   const i=next.findIndex(x=>x.key===row.key)
   if(i===-1)next.push(row)
   else if(next[i].error)next[i]={...next[i],file,error:'',status:'待重试'}
   else{error('已选择同名文件 '+file.name+'，请勿重复添加。');return}
  }
  if(next.length>400){error('一次最多 400 个文件，请分批选择。');return}
  items=next;stopped=false
  if(manifest.value.trim())manifestChanged=true
  draw()
 }
 files.onchange=()=>{add(files.files);files.value=''}
 const area=get('.dropArea')
 area.ondragover=e=>{e.preventDefault()}
 area.ondrop=e=>{e.preventDefault();add(e.dataTransfer.files)}
 get('#fileList').onclick=e=>{
  const el=e.target.closest('[data-pos]')
  if(!el||working)return
  const i=+el.dataset.pos
  if(e.target.matches('[data-remove]')){
   items.splice(i,1)
   if(manifest.value.trim())manifestChanged=true
   draw()
  }else if(e.target.matches('[data-preview]')){
   const audio=get('audio')
   if(objectUrl)URL.revokeObjectURL(objectUrl)
   objectUrl=URL.createObjectURL(items[i].file)
   audio.hidden=false;audio.src=objectUrl
   audio.play().catch(()=>error('浏览器无法试听，请检查音频格式。'))
  }
 }
 get('#fileList').oninput=e=>{
  const field=e.target.dataset.value
  if(field){
   const row=items[+e.target.closest('[data-pos]').dataset.pos]
   row[field]=e.target.value;summary()
  }
 }
 sheet.onchange=async()=>{
  const file=sheet.files[0],ticket=++sheetRevision
  if(!file)return
  sheet.value='';manifestChanged=true;summary()
  get('#manifestName').textContent=file.name+' · 更换清单'
  if(file.size>2*1024*1024){error('清单超过 2 MB，请分批。');return}
  try{
   const data=await file.text()
   if(ticket!==sheetRevision||working||!host.isConnected)return
   manifest.value=data;match()
  }
  catch(e){error(e.message)}
 }
 manifest.oninput=()=>{
  sheetRevision++
  get('#manifestName').textContent='导入 UTF-8 清单'
  manifestChanged=!!manifest.value.trim()
  if(!manifestChanged)match()
  else summary()
 }
 get('#exportSheet').onclick=()=>download('录音清单',[columns,...(items.length?items.map(i=>[i.file.name,i.expected,i.title,i.instruction]):[['sample.wav','','','']])],true)
 function match(){
  try{
   const records=parseManifest(manifest.value)
   const extra=[...records.keys()].find(name=>!items.some(row=>row.key===name))
   if(extra)throw new Error('清单中没有对应录音的文件名为 '+extra+'，请补充录音或修正清单。')
   let matched=0
   for(const row of items){
    const data=records.get(row.key)
    if(row.id)continue
    // 清空或替换清单时撤掉旧指令，保留在表格里手动修改的内容。
    if(row.applied){
     for(const key of ['expected','title','instruction']){
      if(row[key]===row.applied[key])row[key]=row.prior[key]
     }
     delete row.applied;delete row.prior
    }
    if(!data)continue
    row.prior={expected:row.expected,title:row.title,instruction:row.instruction}
    row.applied={...data,title:data.title||row.title}
    Object.assign(row,row.applied);matched++
   }
   manifestChanged=false;draw()
   if(records.size)info.textContent+='。本次匹配 '+matched+' 项，请核对后导入。'
  }catch(e){manifestChanged=true;summary();error(e.message)}
 }
 get('#useSheet').onclick=match
 halt.onclick=()=>{stopped=true;halt.disabled=true;halt.textContent='正在完成当前文件…'}
 const cancel=e=>{
  if(!working)return
  e.preventDefault()
  halt.click()
 }
 modal.addEventListener('cancel',cancel)
 modal.addEventListener('close',()=>{
  modal.removeEventListener('cancel',cancel)
  stopped=true
  if(objectUrl)URL.revokeObjectURL(objectUrl)
  if(host.isConnected)return
  if(selected().length&&location.hash==='#library')go('library')
 },{once:true})
 start.onclick=async()=>{
  if(working||manifestChanged||!items.length)return
  working=true;stopped=false;halt.disabled=false;halt.textContent='完成当前文件后停止'
  get('audio')?.pause()
  summary()
  try{
   for(const [i,row] of items.entries()){
    if(stopped||!host.isConnected)break
    if(row.id)continue
    const stateEl=get('[data-pos="'+i+'"] [data-state]')
    row.error='';row.status='处理中';stateEl.innerHTML=state(row)
    try{
     if(!row.title.trim())throw new Error('请填写标题')
     const form=new FormData()
     form.set('mode','SINGLE');form.set('title',row.title.trim());form.set('expected',row.expected);form.set('instruction',row.instruction)
     const file=/\.wav$/i.test(row.file.name)&&row.file.size<=16*1024*1024?row.file:await pcmFile(row.file)
     if(!host.isConnected)break
     form.append('files',file)
     const sample=await api('samples',form)
     row.id=sample.id
     row.existing=existing.get(sample.id)
     if(!row.existing){existing.set(sample.id,sample.title);app.samples.unshift(sample)}
     row.status=row.existing?'已复用':'已导入'
    }catch(e){row.error=e.message}
    stateEl.innerHTML=state(row)
    stateEl.closest('section').querySelectorAll('[data-value],[data-remove]').forEach(el=>el.disabled=!!row.id)
    summary()
   }
  }finally{
   working=false
   for(const row of items)if(!row.id&&!row.error)row.status='待导入'
   if(host.isConnected)draw()
  }
 }
 use.onclick=()=>{
  const ids=selected()
  if(!ids.length||working)return
  if(!confirmReplacement('使用本次导入的 '+ids.length+' 题另建评测，重新选择版本？'))return
  loadDraft({samples:ids},'批量导入');modal.close();go('new')
  toast('已带入 '+ids.length+' 题，请选择被测系统')
 }
 summary()
}
actions.batchImport=openBatch
