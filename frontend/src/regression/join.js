import {api,modal,app,dialog,esc,link,go,busy,$,button,toast} from '../ui.js'
import {plansPath,money,runName} from './shared.js'

// 登记系统与触发回归是两个独立动作。创建成功后绝不重发系统注册请求。
export async function offerPlans(target){
 const rev=app.revision
 const back=()=>{modal.close();go('targets')}
 if(!app.regressionEnabled){back();toast('版本已保存');return}
 const plans=await api(plansPath).catch(()=>null)
 if(app.revision!==rev||!modal.open)return
 const available=plans?.filter(p=>p.state==='ACTIVE'&&p.baselineName&&!Number(p.openCount))
 if(!available?.length){
  back();toast(plans?'版本已保存':'版本已保存，回归计划暂不可用');return
 }
 dialog('版本已保存 · 是否加入回归',`<form id="regJoin"><h3>${esc(target.name+' · '+target.revision)}</h3>
 <p>选择已启用的计划，本轮用此版本作为候选，原计划不变。外发时逐轮确认，不继承原授权。</p>
 <div id="versionPlans" class="scrollRows">正在核对兼容性…</div>
 <div class="buttons end"><button type="button" id="noJoin">仅保存版本</button>
 <button class="primary" disabled>加入所选计划</button></div></form>`,'wide')
 const form=$('#regJoin')
 const onClose=()=>{if(location.hash.startsWith('#targets')&&rev===app.revision)go('targets')}
 modal.addEventListener('close',onClose,{once:true})
 $('#noJoin').onclick=()=>modal.close()
 const previews=await Promise.all(available.map(async p=>{
  const payload={revision:p.revision,target:target.id}
  try{return {p,payload,...await api(plansPath+'/'+p.id+'/preview-version',payload)}}
  catch(e){return {p,payload,reason:e.message}}
 }))
 if(!form.isConnected)return
 $('#versionPlans').innerHTML=previews.map(({p,definition:d,reason},i)=>
  `<label class="inline"><input type="checkbox" name="plans" value="${i}" ${!d?'disabled':''}>
  <span>${esc(p.name)}<p>${d?esc(d.baselineName)+' · '+d.total+' 通 · '+money(d.estimate)+' · '+(d.external?'等待外发确认':'加入后立即执行'):esc(reason)}</p></span></label>`).join('')
 form.onchange=()=>{form.querySelector('.primary').disabled=!form.querySelector(':checked')}
 form.onsubmit=e=>{
  e.preventDefault()
  const selection=new FormData(form).getAll('plans')
  if(!selection.length)return
  busy(e.submitter,async()=>{
   const rows=[]
   for(const i of selection){
    if(!form.isConnected)return
    const {p,payload}=previews[i]
    try{
     const run=await api(plansPath+'/'+p.id+'/versions',payload)
     rows.push(link('regression/run/'+run.id,p.name+' · '+runName[run.status],'arrow','text'))
    }catch(err){rows.push('<p class="regWarn">'+esc(p.name+' · '+err.message)+'</p>')}
   }
   if(form.isConnected)dialog('回归触发结果','<div class="stack">'+rows.join('')+'</div>'+button('close','返回语音系统'))
  })
 }
}
