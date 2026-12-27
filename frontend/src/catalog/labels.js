import {app,main,$,esc,options,title,button,actions,chip,empty,link,api,go,rows,fail,modal} from '../ui.js'
import {begin} from '../labeling/sources.js'
import {originals} from '../labeling/originals.js'
import {working,feedback,confirmBatch,splits} from '../labeling/jobs.js'
import {qualityCenter} from '../quality/center.js'
import {newRound,root} from '../quality/forms.js'
import {outcome} from '../quality/choice.js'
import {editor} from '../labeling/editor.js'
import {timing} from '../analysis/timing.js'
import {answers} from '../analysis/answers/desk.js'
import {batchCases} from '../labeling/batch-cases.js'
import {compareReferences} from '../labeling/transcript/reference.js'
import {effect} from '../labeling/transcript/effect.js'
import {sections,summary} from '../labeling/overview.js'
import {manage} from '../labeling/queue/progress.js'
import {stage,attachRanges,status,ranges,compareMoments} from '../labeling/queue/work.js'
import {selectionTools} from '../labeling/queue/selection.js'
import {openSemantic} from '../labeling/semantic/selection.js'
import {beginGuide,guide,guideLink} from '../labeling/guide.js'

let picks=new Map(),tag='',records=[],query='',batch='',split='',language='',available=false,progress=new Map(),selected=new Set()
let slice='all',page=0,scope=[],progressView=null
let spans=[]
const pageSize=60
const progressPath='labels/prelabel?compact=true'
const byVersion=(id,version)=>id+'/'+version
const internal=r=>picks.get(byVersion(r.id,r.version))||[]
function applyPicks(items){
 picks=new Map()
 for(const p of items){
  const key=byVersion(p.annotation,p.version)
  if(!picks.has(key))picks.set(key,[])
  picks.get(key).push(p)
 }
 if(!picks.size)tag=''
}
function newerOutput(rows,tasks){
 const versions=new Map(rows.map(r=>[r.id,r.version]))
 for(const t of tasks)if(!versions.has(t.annotation)||t.outputVersion>versions.get(t.annotation))return true
 return false
}
const picker=(items,v,text)=>options({'':text,...Object.fromEntries([...new Set(items)].map(k=>[k,k]))},v)

export async function labels(id,version,rev){
 if(!app.admin){main.innerHTML=empty('语料标注需要管理权限','解锁后查看本机授权语料。',button('unlock','管理授权'));return}
 if(id==='semantic')return (await import('../labeling/semantic/desk.js')).semantic(version,rev)
 if(id==='answers')return answers(version,rev)
 if(id==='timing')return timing(version,rev)
 if(id==='originals')return originals(rev)
 if(id==='effect')return effect(version,rev)
 if(id==='guide')return guide(rev)
 if(['quality','audit','policies'].includes(id))return qualityCenter(id,version,rev)
 if(id&&!['from','batch','pending','timingTodo','convertTodo','inScope','trainOnly'].includes(id))return editor(id,version,rev)
 let [list,jobs,auto,areas]=await Promise.all([api('labels'),api(progressPath),api(root+'picks'),api('labels/ranges')])
 // 同时取列表和任务时，预标可能恰好发布了新版本。
 if(app.revision===rev&&newerOutput(list,jobs.tasks))list=await api('labels')
 if(app.revision!==rev)return
 applyPicks(auto)
 records=list;available=jobs.available
 spans=areas;attachRanges(records,spans)
 const preset={pending:'pending',timingTodo:'timing',convertTodo:'convert',inScope:'inputRisk',trainOnly:'training'}
 if(id==='batch'||preset[id]){
  batch=id==='batch'?records.find(r=>r.id===version)?.batch||'':''
  query=language=split=tag='';page=0;slice=preset[id]||'all'
  selected.clear()
 }
 progress=new Map(jobs.tasks.map(t=>[t.annotation,t]))
 const present=new Set(records.map(r=>r.id))
 selected=new Set([...selected].filter(k=>present.has(k)&&!working(progress.get(k))))
 main.innerHTML=title('语料标注','先看时序任务，再核对用例选区内的提示。',link('labels/semantic','语义标注与转题','annotate')+link('labels/timing','时序复核','wave')+link('labels/answers','回答复核','ear')+link('labels/quality','标注质检','ear')+link('labels/policies','自动采纳','sets')+(app.originalRecordings?link('labels/originals','选现有原声','wave'):'')+button('newLabels','新建标注批次','add','primary'))+
  `<section class="panel labelInventory">
   <div class="spread pad"><div>${chip(available?'本机语音引擎已连接':'基础分段与手工标注',available?'green':'amber')} <span id="labelCount" class="small"></span></div>
   <div class="buttons">${button('clearLabels','清空勾选',null,'text')}${button('sampleLabels','发起抽审','ear')+button('batchLabels','批量预标','wave')}
   <select id="labelFocus" aria-label="时序复核目标" title="首问优先显示长间隔前的位置。互动优先显示插话、附和和后续发言。"><option value="INTERACTION">互动优先</option><option value="FIRST">首问优先</option></select>
   ${button('reviewSelected','连续复核','ear')+button('compareMoments','定位对照')+button('semanticSelected','语义转题')+button('convertSelected','批量转用例','library')}</div></div>
   <div id="labelActionScope" role="status" hidden></div>
   ${guideLink()}
   <div class="qAutoSearch" hidden><span class="small">内部采纳 · 不计人工通过</span><select id="autoFilter" aria-label="内部检索">${options({'':'全部录音',BOUNDARY:'已采纳边界',NUMBER:'含数字',QUESTION:'提问',OTHER:'其他表达'},tag)}</select></div>
   <div class="labelFilter"><input id="labelQuery" type="search" value="${esc(query)}" placeholder="搜索录音、批次或负责人">
   <select id="labelBatch" aria-label="选择标注批次">${picker(list.map(x=>x.batch),batch,'全部批次')}</select>
   <select id="labelLanguage" aria-label="标注语言">${picker(list.map(x=>x.lang),language,'全部语言')}</select>
   <select id="labelSplit" aria-label="标注划分">${options({'':'全部用途',...splits},split)}</select>${button('resetLabels','重置',null,'text')}</div>
   <div id="labelStats"></div><div id="textPriority" hidden></div><div id="labelList"></div><div id="labelPage" hidden></div></section>`
 const filter=()=>{slice='all';page=0;draw(true)}
 $('#autoFilter').onchange=e=>{tag=e.target.value;filter()}
 $('#labelQuery').oninput=e=>{query=e.target.value;filter()}
 $('#labelBatch').onchange=e=>{batch=e.target.value;filter()}
 $('#labelLanguage').onchange=e=>{language=e.target.value;filter()}
 $('#labelSplit').onchange=e=>{split=e.target.value;filter()}
 draw()
 if(id==='from')begin(available,version)
 if(jobs.tasks.some(working))poll(rev)
}

function draw(resetScroll=false){
 $('.qAutoSearch').hidden=!picks.size
 $('#autoFilter').value=tag
 scope=records.filter(x=>(!tag||internal(x).some(p=>(p.prediction.tag||p.field)===tag))&&(!batch||x.batch===batch)&&(!split||x.splitName===split)&&(!language||x.lang===language)&&
  (!query||[x.title,x.assignee,x.batch].join(' ').toLowerCase().includes(query.trim().toLowerCase())))
 summary($('#labelStats'),scope,progress,slice,key=>{slice=key;page=0;draw(true)})
 const visible=scope.filter(r=>sections[slice][1](r,progress.get(r.id)))
 const pages=Math.ceil(visible.length/pageSize)
 page=Math.max(0,Math.min(pages-1,page))
 const shown=visible.slice(page*pageSize,(page+1)*pageSize)
 const pager=$('#labelPage')
 const pagerFocus=pager.contains(document.activeElement)?document.activeElement:null
 pager.hidden=pages<=1
 if(pager.hidden)pager.replaceChildren()
 else{
  pager.innerHTML=`<span>${page*pageSize+1}–${page*pageSize+shown.length} / ${visible.length} 份 · 表头勾选全部筛选结果</span>
   <div><button type="button" id="pickLabelFirst">勾选前 200 份</button><button type="button" id="pickLabelPage">勾选本页</button></div>
   <div>${button('pageLabels:prev','上一页')}${button('pageLabels:next','下一页')}</div>`
  pager.querySelector('[data-act="pageLabels:prev"]').disabled=!page
  pager.querySelector('[data-act="pageLabels:next"]').disabled=page===pages-1
 }
 const selectable=visible.filter(r=>!working(progress.get(r.id)))
 const all=selectable.length&&selectable.every(r=>selected.has(r.id))
 const heading=`<input type="checkbox" aria-label="勾选筛选结果" id="labelAll" ${all?'checked':''} ${selectable.length?'':'disabled'}>`
 const box=$('#labelList'),scroll=resetScroll?0:box.firstElementChild?.scrollTop||0
 const focus=box.contains(document.activeElement)?document.activeElement?.dataset?.record:null
 box.innerHTML=visible.length?rows(['选择','录音与批次','语种与用途','负责人','最近预标','已处理 / 总段数','时序与选区',''],shown.map(r=>{
  const t=progress.get(r.id)
  return `<tr><td><input type="checkbox" data-record="${esc(r.id)}" aria-label="选择 ${esc(r.title)}" ${working(t)?'disabled':''} ${selected.has(r.id)?'checked':''}></td>
   <td class="name">${link('labels/'+r.id,r.title,null,'text labelTitle')}<p>${esc(r.batch)}</p>${r.differences?link('labels/'+r.id+'/text',r.differences+' 处转写分歧',null,'text proofTag'):''}${r.leads?chip('核对开头','amber'):''}${r.cues?chip('动作提示','blue'):''}${[...new Set(internal(r).map(p=>outcome[p.prediction.tag]||'语音边界'))].map(t=>chip('内部 · '+t,'blue')).join('')}</td>
   <td>${esc(r.lang)} · ${chip(splits[r.splitName]||r.splitName)}<p>${r.paired?'双轨':'单轨'}</p></td>
   <td>${esc(r.assignee||'未分配')}</td><td>${feedback(t)}</td>
   <td>${r.reviewed||0} / ${r.total}<div class="meter"><i style="width:${100*Number(r.reviewed||0)/(r.total||1)}%"></i></div>
    <p>${r.splitName==='train'?'完整通过 '+r.complete:'已确认 '+r.confirmed+' 段'} · 用例 ${r.caseCount||0}</p></td>
   <td class="rangeStatus">${status(r)}</td><td>${link('labels/'+r.id,'听音标注','ear','text')}<small>v${r.version} ${r.usable&&r.timed?link('labels/semantic/'+r.id,r.semanticDrafts?'看语义草稿':'语义转题',null,'text'):''}</small></td></tr>`
 }).join(''),'labTable'):empty(records.length?'没有匹配的标注':'还没有标注批次',records.length?'调整筛选条件，或从一份录音开始。':'从自有录音新建批次，本机预标完成后在此复核。',records.length?button('resetLabels','清空筛选'):button('newLabels','从录音开始','add'))
 if(visible.length)box.querySelector('th').innerHTML=heading
 box.firstElementChild.scrollTop=scroll
 if(focus)box.querySelector('[data-record="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
 const update=selectionTools(records,visible,selectable,shown,selected,slice,draw)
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
 if(pagerFocus)(pagerFocus.id?document.getElementById(pagerFocus.id):pager.querySelector('[data-act="'+pagerFocus.dataset.act+'"]'))?.focus({preventScroll:true})
}
function poll(rev,step=0){
 setTimeout(async()=>{
  if(rev!==app.revision)return
  try{
   if(document.hidden){poll(rev,step);return}
   const ids=Array.from(progress.values()).filter(working).map(t=>t.annotation)
   let next=new Map(progress),changed=false,fullResponse=true
   const edits=new Map()
   for(let offset=0;offset<ids.length;offset+=200){
    const part=ids.slice(offset,offset+200)
    const result=await api('labels/prelabel/watch',part)
    if(rev!==app.revision)return
    if(result.tasks.length!==part.length)fullResponse=false
    for(const t of result.tasks){
     const prior=progress.get(t.annotation)
     if(!prior||prior.id!==t.id||prior.updated!==t.updated||prior.state!==t.state||prior.done!==t.done||prior.total!==t.total){
      changed=true;next.set(t.annotation,t)
     }
    }
    for(const r of result.records)edits.set(r.id,r)
   }
   // 同步其他标签页的入队和续跑。收尾时再次核对，避免错过从其他页面发起的任务。
   if(!fullResponse||step%10===9||!Array.from(next.values()).some(working)){
    const jobs=await api(progressPath)
    if(rev!==app.revision)return
    next=new Map(jobs.tasks.map(t=>[t.annotation,t]));changed=true
   }
   let data=edits.size?records.map(r=>edits.get(r.id)||r):records
   if(newerOutput(data,next.values())){
    const [list,auto]=await Promise.all([api('labels'),api(root+'picks')])
    if(rev!==app.revision)return
    applyPicks(auto);data=list;changed=true
   }else if(Array.from(edits.values()).some(r=>next.get(r.id)?.outputVersion)||!Array.from(next.values()).some(working)){
    const auto=await api(root+'picks')
    if(rev!==app.revision)return
    applyPicks(auto)
   }
   if(changed){
    records=data;progress=next;attachRanges(records,spans)
    selected=new Set([...selected].filter(id=>!working(progress.get(id))))
    draw();progressView?.(records,progress)
   }
   if(Array.from(next.values()).some(working))poll(rev,step+1)
  }catch(e){if(rev===app.revision){fail(e);poll(rev,step)}}
 },2000)
}
actions.newLabels=()=>begin(available)
actions.clearLabels=()=>{selected.clear();draw()}
actions.resetLabels=()=>{batch=split=query=language=tag='';page=0;slice='all';go('labels')}
actions.pageLabels=side=>{page+=side==='prev'?-1:1;draw(true)}
actions.manageLabels=()=>{
 progressView=manage(scope,progress,new Set(selected),()=>{if($('#labelStats'))go('labels')})
 modal.addEventListener('close',()=>{progressView=null},{once:true})
}
actions.batchLabels=()=>confirmBatch(records.filter(r=>selected.has(r.id)),available,()=>{selected.clear();go('labels')})
const proofItems=()=>records.filter(r=>selected.has(r.id)&&r.differences>0)
// 列表按最近修改排序。公开题转题沿用稳定的批次、原题名和来源顺序，保存新版本后不反转。
const materialOrder=new Intl.Collator('zh-CN',{numeric:true})
function forConversion(){
 const inputs=records.filter(r=>selected.has(r.id))
 if(inputs.every(x=>x.sourceId?.startsWith('material:'))){
  inputs.sort((a,b)=>materialOrder.compare(a.batch,b.batch)||materialOrder.compare(a.title,b.title)||a.id.localeCompare(b.id))
 }
 return inputs
}
actions.proofSelected=()=>beginGuide(proofItems(),'text')
actions.referenceSelected=()=>compareReferences(forConversion(),()=>go('labels'))
actions.reviewSelected=()=>beginGuide(records.filter(r=>selected.has(r.id)&&stage(r)==='timing'&&!working(progress.get(r.id))),'timing',$('#labelFocus').value)
actions.semanticSelected=()=>openSemantic(records.filter(r=>selected.has(r.id)&&r.usable&&r.timed>0))
actions.compareMoments=()=>compareMoments(records.filter(r=>selected.has(r.id)))
actions.labelRange=id=>ranges(records.find(v=>v.id===id))
actions.sampleLabels=()=>newRound(records.filter(r=>selected.has(r.id)),null,()=>selected.clear())
actions.convertSelected=()=>batchCases(forConversion(),()=>go('labels'))
