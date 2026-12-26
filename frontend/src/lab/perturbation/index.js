import {app,api,esc,main} from '../../ui.js'
import {factors} from './model.js'
import {bindConditions,permission} from './conditions.js'
import {showResult} from './results.js'

let release
export function leavePerturbation(){
 release?.()
 release=null
}

async function audio(input,stamp,sample,track){
 const {wav}=await api('perturbation/audio',{input,stamp,sample,changed:track==='changed'})
 if(!wav)throw Error('该段原声不可用')
 const binary=atob(wav)
 const bytes=new Uint8Array(binary.length)
 for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i)
 return new Blob([bytes],{type:'audio/wav'})
}

function frozenConditions(input,restricted){
 const level=input.kind==='NOISE'?' · 振幅上限 '+input.level:''
 return `<section class="panel ptFrozen">
  <h3>${factors[input.kind]} · 每帧 ${input.rate}%${level} · 种子 ${input.seed}</h3>
  <small>已保存的试算只读。试听按原参数重建音频，再核对摘要。</small>
  ${restricted?`<label class="inline"><input type="checkbox" data-grant>${permission}</label>`:''}
 </section>`
}

export async function perturbation(id,{saved,enableSave},rev){
 leavePerturbation()
 const root=main.querySelector('#validationBody')
 if(!root||rev!==app.revision)return
 const sources=await api('perturbation/sources').catch(error=>{
  // 已保存的结果不依赖当前用例库，来源不可用时仍能核对冻结的数字。
  if(saved)return []
  throw error
 })
 if(rev!==app.revision||!root.isConnected)return
 const titles=new Map(sources.map(s=>[s.id,s.title]))
 const needsGrant=saved?.result.rows.some(row=>!row.demo)
 root.innerHTML=`<div class="ptLab">
  ${saved?frozenConditions(saved.input,needsGrant):'<form class="panel ptForm"></form>'}
  <div data-out></div>
 </div>`
 const out=root.querySelector('[data-out]'),form=root.querySelector('.ptForm')
 let revision=0,clearPlayer
 function reset(){
  revision++
  clearPlayer?.()
  clearPlayer=null
  enableSave(null)
 }
 release=()=>{
  revision++
  clearPlayer?.()
 }
 function show(input,result,authorized){
  const names=result.rows.map((row,i)=>titles.get(row.sample)||'原声组 '+(i+1))
  clearPlayer=showResult(out,{
   input,result,titles:names,
   load:async(row,track)=>{
    if(result.rows.some(r=>!r.demo)&&!authorized)throw Error('请在上方确认原声处理权限')
    return audio({...input,authorized},result.stamp,row.sample,track)
   }
  })
 }
 if(saved){
  show(saved.input,saved.result,false)
  const grant=root.querySelector('[data-grant]')
  if(grant)grant.onchange=()=>{
   clearPlayer?.()
   show(saved.input,saved.result,grant.checked)
  }
  return
 }
 function invalidate(){
  reset()
  form.querySelector('[type=submit]').disabled=false
  out.innerHTML='<p class="ptQuiet" role="status">条件已变更，重新试算后可比较与保存。</p>'
 }
 async function run(input){
  reset()
  const token=revision
  const current=()=>token===revision&&app.revision===rev&&root.isConnected
  const button=form.querySelector('[type=submit]')
  button.disabled=true
  out.innerHTML='<p class="ptQuiet" role="status">正在逐帧比对原声与受扰输入…</p>'
  try{
   const result=await api('perturbation/preview',input)
   if(!current())return
   show(input,result,input.authorized)
   enableSave(requestId=>api('perturbation/save',{input,requestId,stamp:result.stamp}))
  }catch(error){
   if(current())out.innerHTML=`<p class="warn" role="alert">${esc(error.message)}。请检查条件后重新试算。</p>`
  }finally{
   if(current())button.disabled=false
  }
 }
 bindConditions(form,sources,{invalidate,run})
}
