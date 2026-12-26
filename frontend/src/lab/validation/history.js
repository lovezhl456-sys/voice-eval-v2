import {api,app,busy,date,dialog,esc,go,icon,link,modal,requestId,toast} from '../../ui.js'

export const savedPath=(kind,id)=>'validation/'+kind+'/saved~'+id

export function bindSave(button,kind,rev){
 let current=null
 let pending=false
 function update(){
  button.disabled=pending||!current
  button.textContent=pending?'正在保存…':'保存结果'
 }
 button.onclick=async()=>{
  if(!current||pending)return
  const entry=current
  pending=true
  update()
  try{
   const {id}=await entry.save(entry.key)
   if(app.revision!==rev)return
   if(entry===current)go(savedPath(kind,id))
   else toast('上一份结果已保存，可在试验记录中查看')
  }catch(error){
   if(app.revision===rev)toast(error.message)
  }finally{
   pending=false
   update()
  }
 }
 // 同一次预览的超时重试沿用提交号，任何输入修改都由专项页面主动撤销保存资格。
 return save=>{
  if(!button.isConnected||app.revision!==rev)return
  current=save?{save,key:requestId()}:null
  update()
 }
}

export async function openHistory(kind,name,rev){
 const page=async index=>{
  const {entries,more}=await api('trials/'+kind+'?page='+index)
  if(app.revision!==rev||index>0&&!modal.open)return
  const items=entries.map(r=>`<a class="trialEntry" href="#${savedPath(kind,r.id)}">
   <span>${esc(r.title)}</span><small>${date(r.created)}</small>${icon('arrow')}
  </a>`).join('')
  dialog(name+' · 试验记录',`<div class="trialHistory">
   <p>只列出手动保存的结果。打开记录会保留当时的条件和判断。</p>
   ${items||'<div class="hint">还没有记录。运行试验后，点「保存结果」即可在这里查看。</div>'}
   <div class="spread"><small>第 ${index+1} 页</small><div class="buttons">
   ${index?'<button data-prev>上一页</button>':''}${more?'<button data-next>下一页</button>':''}
   ${link('validation/'+kind,'新建试验','add')}</div></div></div>`)
  for(const a of modal.querySelectorAll('.trialHistory a'))a.onclick=()=>modal.close()
  for(const [key,step] of [['[data-prev]',-1],['[data-next]',1]]){
   const control=modal.querySelector(key)
   if(control)control.onclick=()=>busy(control,()=>page(index+step))
  }
 }
 await page(0)
}
