import {app,main,link,button,empty,busy,api} from '../../ui.js'
import {change,retry} from './actions.js'
import {expand} from './data.js'
import {deskView} from './views.js'
import {renderResults} from './results.js'

function restoreState(path){
 const prior=history.state?.issuePage
 const state=prior?.path===path?prior:{path,tab:'groups',family:'',symptom:'',text:'',page:0,panel:[],cards:[]}
 state.selection??={}
 state.stepPages??={}
 return state
}

// 回放引用指向原通话，保留入口提供的话轮号与毫秒位置。
function resolveScope(data,job,windowed,section){
 const [focusId,raw]=(section||'').split('?')
 const args=new URLSearchParams(raw)
 const picked=data.byId.get(focusId)
 const focus=picked?.reference?data.byId.get(picked.reference):picked
 const turn=Math.max(1,parseInt(args.get('turn'),10)||1)
 const ms=args.has('ms')?parseInt(args.get('ms'),10):focus?.cue
 const locationPin={turn,ms:Number.isFinite(ms)?ms:null}
 const scoped=job?data.runs.filter(r=>r.job===job):data.runs
 return {job,windowed,scoped,focusId,focus,locationPin}
}

function bindControls(root,state,draw,remember,perform){
 const filter=root.querySelector('form')
 function resetResults(){
  state.page=0
  state.panel=[]
  state.selection={}
  state.stepPages={}
  draw()
 }
 // 搜索词仅用于本页，不作为表单参数提交或写入地址。
 filter.onsubmit=e=>e.preventDefault()
 filter.oninput=()=>{
  const fields=filter.elements
  state.text=fields.needle.value
  state.family=fields.family.value
  state.symptom=fields.symptom.value
  resetResults()
 }
 filter.onreset=e=>{
  e.preventDefault()
  for(const el of filter.querySelectorAll('input,select'))el.value=''
  Object.assign(state,{text:'',family:'',symptom:''})
  resetResults()
 }
 root.onchange=event=>{
  const input=event.target.closest('[data-issue-check]')
  if(!input)return
  const box=input.closest('[data-issue-steps]')
  const key=box.dataset.issueSteps
  const chosen=new Set(state.selection[key])
  if(input.checked)chosen.add(input.dataset.issueCheck)
  else chosen.delete(input.dataset.issueCheck)
  state.selection[key]=[...chosen]
  box.querySelector('[data-issue-count]').textContent='已选 '+chosen.size+' 题次'
  remember()
 }
 root.onclick=event=>{
  const control=event.target.closest('button')
  if(!control)return
  const {tab,page,issueAction}=control.dataset
  if(tab){
   state.tab=tab
   resetResults()
  }else if(page){
   state.page+=Number(page)
   state.selection={}
   draw()
   root.querySelector('.tabs').scrollIntoView({block:'nearest'})
  }else if(issueAction){
   busy(control,()=>perform(issueAction,control))
  }
 }
}

export async function issues(id,section,rev){
 if(!app.trends){
  main.innerHTML=empty('版本趋势已关闭','原始数据仍在任务报告中。',link('jobs','评测任务'))
  return
 }
 const path=location.hash
 const windowed=id==='window'
 const job=windowed||id==='all'?'':id||''
 const query=windowed?history.state?.issueWindow:{}
 if(!query){
  main.innerHTML=empty('未找到原趋势范围','请从趋势重新选择当前分段，或直接查看全部固定批次。',link('trends','版本趋势')+link('issues','全部问题'))
  return
 }
 const state=restoreState(path)
 const fresh=()=>app.revision===rev&&location.hash===path
 const remember=()=>{if(fresh())history.replaceState({...history.state,issuePage:state},'')}

 async function afterSave(key){
  if(!fresh())return
  try{await load(key)}
  catch{
   if(fresh())main.innerHTML=empty('保存成功，刷新未完成','请重新读取最新记录。',button('retry','重新读取'))
  }
 }

 async function load(saved){
  const response=await api('issues/query',{...query,compact:true})
  if(!fresh())return
  const data=expand(response)
  const scope=resolveScope(data,job,windowed,section)
  if(saved)Object.assign(state,{tab:'cards',cards:[saved],text:'',family:'',symptom:'',page:0})
  main.innerHTML=deskView(data,scope,state)
  if(app.admin&&section?.startsWith('media?')){
   const point=new URLSearchParams(section.split('?')[1])
   const id=point.get('take'),frame=Number(point.get('frame'))
   if(/^[0-9a-f]{32}$/.test(id||'')&&Number.isInteger(frame)&&frame>=0&&frame<3000)
    main.insertAdjacentHTML('afterbegin','<p class="mr-note">来自合成实验 · 帧 '+frame+'，'+frame*20+' ms。请核对原问题后再保存处置，实验不改变正式结论。 '+
     link('validation/media/run~'+id+'?frame='+frame,'返回差异点',null,'text')+'</p>')
  }
  const root=main.querySelector('.issueDesk')
  if(!data.runs.length)return

  function perform(action,control){
   const run=data.byId.get(control.dataset.run)
   if(action==='retry')return retry([run],fresh)
   if(action==='selected'){
    const key=control.closest('[data-issue-steps]').dataset.issueSteps
    return retry((state.selection[key]||[]).map(id=>data.byId.get(id)),fresh)
   }
   const card=data.cards.find(c=>c.id===control.dataset.card)
   const group=control.closest('.issueGroup')
   let pin=null
   if(control.closest('.issueFocus'))pin=scope.locationPin
   else if(group)pin={symptom:data.groups[+group.dataset.index].symptom}
   change(action,run,card,data,pin,afterSave)
  }

  const draw=()=>renderResults(root,data,scope,state,fresh,remember)
  bindControls(root,state,draw,remember,perform)
  draw()
  if(saved)root.querySelector('.issueCard[open]')?.scrollIntoView({block:'nearest'})
 }
 await load()
}
