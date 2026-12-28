import {totals} from '../planning/scope.js'
import {app,$,modal,draft,dialog,save,go,button,options,esc,toast} from '../ui.js'

const version=id=>app.targets.find(t=>t.id===id)
const label=id=>{
 const target=version(id)
 return target?target.name+' · '+target.revision:'已停用版本'
}
const cost=ids=>{
 const {reserve}=totals({...draft,targets:ids},ids.map(version))
 return reserve==null?'待核对':'$'+reserve.toFixed(4)
}

export function changeSummary(){
 if(!app.previousTargets||draft.selection||draft.basis||!Number.isInteger(draft.repeats)||draft.repeats<1||draft.repeats>10)return ''
 const before=app.previousTargets,now=draft.targets
 const added=now.filter(id=>!before.includes(id)),removed=before.filter(id=>!now.includes(id))
 const runs=draft.mode==='INBOUND'?1:draft.samples.length*draft.repeats
 if(!added.length&&!removed.length)return ''
 return `<div class="small rangeChange">${added.length?'新增 '+esc(added.map(label).join('、')):''}
  ${removed.length?'移除 '+esc(removed.map(label).join('、')):''}
  <br>按当前选题，${runs*before.length} → ${runs*now.length} 通 · 预留 ${cost(before)} → ${cost(now)}</div>`
}

export function versionOrder(){
 if(draft.basis||draft.selection||draft.targets.length<2)return ''
 return '<div class="versionOrder">'+draft.targets.map((id,i)=>'<div><span><b>'+
  (i?'候选 '+String.fromCharCode(65+i):'基线 A')+'</b>　'+esc(label(id))+'</span>'+
  (i?'<button class="text" type="button" data-first="'+i+'" aria-label="把 '+esc(label(id))+' 设为基线">设为基线</button>':'')+'</div>').join('')+'</div>'
}

export function updateVersions(ids){
 app.previousTargets=[...draft.targets]
 draft.targets=ids
 save()
}

// 配置管理与评测草稿分开。只有显式加入当前评测才改变选择。
export function includeTarget(target){
 const added=!app.targets.some(t=>t.id===target.id)
 if(added)app.targets.unshift(target)
 if(draft.selection && draft.selection.job!==draft.basis){
  toast('补跑时版本已固定，请另建评测或直接按原计划补跑')
  go('new')
  return
 }
 if(draft.targets.includes(target.id)){go('new');return}
 const limit=draft.basis||draft.mode==='INBOUND'?1:5
 let applied=false
 const apply=ids=>{
  applied=true
  if(!draft.targets.length&&target.kind==='SIP'&&!draft.basis&&draft.mode==='DIRECT')draft.mode='PHONE'
  updateVersions(ids)
  modal.close();go('new')
 }
 if(draft.targets.length<limit){apply([...draft.targets,target.id]);return}
 dialog('选择要替换的版本',`<form id="replaceVersion"><p>${limit===1?'当前任务仅允许一个版本。':'已选满五个版本。'}加入 ${esc(label(target.id))} 前，请确认要移除的版本。</p>
 <label>要移除的版本<select required name="old">${options({'':'请选择',...Object.fromEntries(draft.targets.map((id,i)=>[id,(i===0&&limit>1?'基线 A · ':'')+label(id)]))},'')}</select></label>
 <div class="buttons end">${button('close','保留原选择')}<button class="primary">确认替换</button></div></form>`)
 if(added)modal.addEventListener('close',()=>{
  if(!applied&&location.hash==='#new')go('new')
 },{once:true})
 $('#replaceVersion').onsubmit=e=>{
  e.preventDefault()
  const old=e.currentTarget.elements.old.value
  apply(draft.targets.map(id=>id===old?target.id:id))
 }
}
