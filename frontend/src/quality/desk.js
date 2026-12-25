import {subjects,outcome,formFields,bindChoice} from './choice.js'

const code=location.hash.slice(1)
const area=document.getElementById('reviewDesk'),login=document.getElementById('identify')
const error=document.getElementById('deskError'),root=document.documentElement
let token='',admin='',reviewer='',clips=[]
const pref=localStorage.getItem('voice-appearance')
root.dataset.theme=!pref||pref==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):pref
document.getElementById('deskTheme').onclick=()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark'}
window.addEventListener('hashchange',()=>location.reload())
function stop(){
 for(const el of area.querySelectorAll('audio'))el.pause()
 clips.forEach(u=>URL.revokeObjectURL(u));clips=[]
}
window.addEventListener('pagehide',stop)
async function api(data){
 const headers={}
 if(admin)headers['X-Voice-Admin']=admin
 const opts={cache:'no-store',headers}
 if(data){
  headers['Content-Type']='application/json';headers['X-Voice-Token']=token
  opts.method='POST';opts.body=JSON.stringify({code,reviewer,...data})
 }
 const res=await fetch('./api/labels/quality/'+(data?'desk':'session'),opts)
 if(res.status===403&&login.isConnected)document.getElementById('needAdmin').hidden=false
 const obj=await res.json()
 if(!res.ok)throw Error(obj.message||'请求失败，请重新进入当前席位')
 return obj
}
function player(b64,label){
 const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
 const u=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));clips.push(u)
 return `<label>${label}<audio preload="metadata" src="${u}" controls></audio></label>`
}
async function load(){
 const r=await api({})
 stop()
 if(r.finished){
  area.innerHTML=`<h1>本席已完成</h1><p>${r.total} 项判断已保存。现在可以关闭此页。管理员会在两份意见齐全后处理分歧。</p>`
  return
 }
 const first=r.stage==='FIRST'
 const prefix=r.subject==='TURN'
 const label=first?'只听至判断点':prefix?'听后文再核对':'独立核对'
 area.innerHTML=`<div class="spread"><span class="chip">${subjects[r.subject]}</span><span class="small">${r.seq} / ${r.total}</span></div>
  <h1>${label}</h1>
  <p>${first?'提交初判后才能听后文，原判断会保留。':prefix?'刚才选了「'+outcome[r.initial]+'」。判断点在本段 '+r.point+' ms。'+(r.point===r.duration?'此处已到原声末尾。':'请结合后文重新判断。'):'不确定时可选择无法确认，由另一位独立复核。'}</p>
  <div class="qClip">${player(r.audio,'客户 · '+r.duration+' ms')}${r.peer?player(r.peer,'同一时段 · 对侧'):''}</div>
  <form id="decision">${formFields(r.subject,r.duration)}
  <div class="buttons end"><button class="primary">${first?'保存初判并查看后文':'保存判断并继续'}</button></div></form>`
 const form=area.querySelector('form')
 const choice=bindChoice(form,area.querySelector('audio'))
 const began=Date.now()
 form.onsubmit=async e=>{
  e.preventDefault()
  if(form.inert)return
  const data=choice()
  form.inert=true;error.textContent=''
  try{
   await api({stage:r.stage,item:r.item,receipt:r.receipt,choice:data,elapsed:Math.max(0,Math.min(86400000,Date.now()-began))})
   await load()
  }catch(err){error.textContent=err.message+'　如已提交，刷新后将继续未完成的部分。'}
  finally{form.inert=false}
 }
 window.scrollTo(0,0)
}
login.onsubmit=async e=>{
 e.preventDefault()
 if(login.inert)return
 login.inert=true;error.textContent=''
 try{
  admin=login.elements.manager.value
  reviewer=login.elements.reviewer.value.trim()
  token=(await api()).csrf
  login.elements.manager.value=''
  await load()
 }catch(err){error.textContent=err.message}
 finally{login.inert=false}
}
if(!/^[a-f0-9-]{36}$/.test(code))error.textContent='缺少有效的盲审入口，请从质检任务重新打开。'
else api().then(()=>{login.querySelector('button').disabled=false}).catch(err=>{
 if(!document.getElementById('needAdmin').hidden)login.querySelector('button').disabled=false
 else error.textContent=err.message
})
