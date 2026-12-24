import {app,main,$,esc,options,title,button,actions,chip,empty,link,api,go,rows,fail} from '../ui.js'
import {begin} from '../labeling/sources.js'
import {working,feedback,confirmBatch,splits} from '../labeling/jobs.js'
import {editor} from '../labeling/editor.js'

let records=[],query='',batch='',split='',language='',available=false,progress=new Map(),selected=new Set()
const picker=(items,v,text)=>options({'':text,...Object.fromEntries([...new Set(items)].map(k=>[k,k]))},v)

export async function labels(id,version,rev){
 if(!app.admin){main.innerHTML=empty('语料标注需要管理权限','解锁后查看本机授权语料。',button('unlock','管理授权'));return}
 if(id&&id!=='from')return editor(id,version,rev)
 const [list,jobs]=await Promise.all([api('labels'),api('labels/prelabel')])
 if(app.revision!==rev)return
 records=list;available=jobs.available
 progress=new Map(jobs.tasks.map(t=>[t.annotation,t]))
 selected=new Set([...selected].filter(k=>records.some(x=>x.id===k)&&!working(progress.get(k))))
 const sum=k=>records.reduce((s,x)=>s+Number(x[k]||0),0)
 main.innerHTML=title('语料标注','先定位声音和停顿，复核助手应该何时回应，再把确认过的片段做成评测题。',button('newLabels','新建标注批次','add','primary'))+
  `<div class="labelSummary panel">${[['录音来源',new Set(list.map(x=>x.sourceId)).size],['标注批次',new Set(list.map(x=>x.batch)).size],['录音记录',list.length],['片段记录',sum('total')],['人工已处理',sum('reviewed')],['关联用例',sum('caseCount')]].map(([n,v])=>`<div><span>${n}</span><strong>${v}</strong></div>`).join('')}</div>
   <section class="panel labelInventory">
   <div class="spread pad"><div>${chip(available?'本机语音引擎已连接':'基础分段与手工标注',available?'green':'amber')} <span id="labelCount" class="small"></span></div>
   <div class="buttons">${button('clearLabels','清空勾选',null,'text')}${button('batchLabels','批量预标','wave')}</div></div>
   <div class="labelFilter"><input id="labelQuery" type="search" value="${esc(query)}" placeholder="搜索录音、批次或负责人">
   <select id="labelBatch" aria-label="选择标注批次">${picker(list.map(x=>x.batch),batch,'全部批次')}</select>
   <select id="labelLanguage" aria-label="标注语言">${picker(list.map(x=>x.lang),language,'全部语言')}</select>
   <select id="labelSplit" aria-label="标注划分">${options({'':'全部用途',...splits},split)}</select>${button('resetLabels','重置',null,'text')}</div><div id="labelList"></div></section>`
 $('#labelQuery').oninput=e=>{query=e.target.value;draw()}
 $('#labelBatch').onchange=e=>{batch=e.target.value;draw()}
 $('#labelLanguage').onchange=e=>{language=e.target.value;draw()}
 $('#labelSplit').onchange=e=>{split=e.target.value;draw()}
 draw()
 if(id==='from')begin(available,version)
 if(jobs.tasks.some(working))poll(rev)
}

function draw(){
 const visible=records.filter(x=>(!batch||x.batch===batch)&&(!split||x.splitName===split)&&(!language||x.lang===language)&&
  (!query||[x.title,x.assignee,x.batch].join(' ').toLowerCase().includes(query.trim().toLowerCase())))
 const selectable=visible.filter(r=>!working(progress.get(r.id)))
 const all=selectable.length&&selectable.every(r=>selected.has(r.id))
 const heading=`<input type="checkbox" aria-label="勾选筛选结果" id="labelAll" ${all?'checked':''} ${selectable.length?'':'disabled'}>`
 const box=$('#labelList'),scroll=box.firstElementChild?.scrollTop||0
 const focus=box.contains(document.activeElement)?document.activeElement?.dataset?.record:null
 box.innerHTML=visible.length?rows(['选择','录音与批次','语种与用途','负责人','预标任务','人工处理 / 总段数','版本',''],visible.map(r=>{
  const t=progress.get(r.id)
  return `<tr><td><input type="checkbox" data-record="${esc(r.id)}" aria-label="选择 ${esc(r.title)}" ${working(t)?'disabled':''} ${selected.has(r.id)?'checked':''}></td>
   <td class="name">${link('labels/'+r.id,r.title,null,'text labelTitle')}<p>${esc(r.batch)}</p></td>
   <td>${esc(r.lang)} · ${chip(splits[r.splitName]||r.splitName)}<p>${r.paired?'双轨':'单轨'}</p></td>
   <td>${esc(r.assignee||'未分配')}</td><td>${feedback(t)}</td>
   <td>${r.reviewed||0} / ${r.total}<div class="meter"><i style="width:${100*Number(r.reviewed||0)/(r.total||1)}%"></i></div>
    <p>完整通过 ${r.complete} · 用例 ${r.caseCount||0}</p></td>
   <td>v${r.version}</td><td>${link('labels/'+r.id,'听音标注','ear','text')}</td></tr>`
 }).join(''),'labTable'):empty(records.length?'没有匹配的标注':'还没有标注批次',records.length?'调整筛选条件，或从一份录音开始。':'从自有录音新建批次，本机预标完成后在此复核。',records.length?button('resetLabels','清空筛选'):button('newLabels','从录音开始','add'))
 if(visible.length)box.querySelector('th').innerHTML=heading
 box.firstElementChild.scrollTop=scroll
 if(focus)box.querySelector('[data-record="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
 function update(){
  $('#labelCount').textContent='显示 '+visible.length+' 份 · 已选 '+selected.size+' 份'
  $('[data-act="batchLabels"]').disabled=!selected.size
  $('[data-act="clearLabels"]').disabled=!selected.size
  const a=$('#labelAll')
  if(a){a.checked=!!selectable.length&&selectable.every(r=>selected.has(r.id));a.indeterminate=!a.checked&&selectable.some(r=>selected.has(r.id))}
 }
 box.onchange=e=>{
  if(e.target.id==='labelAll'){
   for(const r of selectable)if(e.target.checked)selected.add(r.id);else selected.delete(r.id)
   draw();$('#labelAll')?.focus({preventScroll:true});return
  }
  const id=e.target.dataset.record
  if(!id)return
  if(e.target.checked)selected.add(id);else selected.delete(id)
  update()
 }
 update()
}
function poll(rev){
 setTimeout(async()=>{
  if(rev!==app.revision)return
  try{
   const [list,jobs]=await Promise.all([api('labels'),api('labels/prelabel')])
   if(rev!==app.revision)return
   records=list;progress=new Map(jobs.tasks.map(t=>[t.annotation,t]));draw()
   if(jobs.tasks.some(working))poll(rev)
  }catch(e){if(rev===app.revision)fail(e)}
 },2000)
}
actions.newLabels=()=>begin(available)
actions.clearLabels=()=>{selected.clear();draw()}
actions.resetLabels=()=>{batch=split=query=language='';go('labels')}
actions.batchLabels=()=>confirmBatch(records.filter(r=>selected.has(r.id)),available,()=>{selected.clear();go('labels')})
