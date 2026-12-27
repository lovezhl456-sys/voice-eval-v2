import {modal,dialog,esc,busy,toast} from '../../ui.js'
import {request} from './selection.js'
import {dollars,caption,seconds} from './evidence.js'

// 不把题目对象或浏览器中的编辑值提交给处理器。服务端会按签名和版本重取选区。
export async function authorize(rows,refresh,alive){
 if(!rows.length||rows.length>100)throw new Error('请勾选 1 至 100 道待起草题目')
 const pins=rows.map(r=>r.source.pin)
 const plan=await request('preview',pins)
 if(!alive())return
 const counts=k=>plan.entries.reduce((s,p)=>s+p[k],0)
 const retry=plan.entries.some(p=>p.attempt>1)
 const details=rows.map(({source:s,task})=>`<details><summary>${esc(s.name)} · ${caption({source:s})} · ${seconds(s.request.fromMs)} – ${seconds(s.request.toMs)}${task?.state==='UNKNOWN'?' · 之前费用待核':''}</summary>
   ${s.passages.map(p=>'<p>'+esc(p.text)+'</p>').join('')}</details>`).join('')
 dialog('核对本次语义标注',`<div class="semAuth">
  <p><b>${pins.length} 题 · ${counts('count')} 段客户转写 · ${counts('characters')} 字符</b></p>
  <p>通过现有网关发送给 ${esc(plan.model)}。只发下列客户文字，不发音频、对侧、题名、已有判据或人工意见。</p>
  <p>本次费用上限 ${dollars(plan.maxNanoUsd)}，按最大输入输出保守估算。与日常电话等共享北京时间每日 50 美元额度，按网关结算。</p>
  ${retry?'<p class="semWarn">含重新提交的题目，可能再次计费。上次未收到回执的费用仍需核对。</p>':''}
  <div class="semReceipts">${details}</div>
  <label class="semTick"><input type="checkbox">已核对选区、授权和费用，同意本次发送</label>
  <div class="buttons end"><button type="button" class="primary" id="semCommit" disabled>发送 ${pins.length} 题并起草</button></div></div>`,'wide')
 const ok=modal.querySelector('#semCommit'),check=modal.querySelector('.semTick input')
 check.onchange=()=>{ok.disabled=!check.checked}
 ok.onclick=()=>busy(ok,async()=>{
  if(!check.checked||!alive())return
  check.disabled=true
  try{
   await request('start',{pins,signature:plan.signature,consent:true})
   if(ok.isConnected)modal.close()
   toast('已加入语义标注队列，核准前不会写入正式判据')
   await refresh()
  }catch(e){
   if(e.offline||e.status>=500){
    if(ok.isConnected)modal.close()
    await refresh()
    throw new Error('请查看当前处理状态及回执，未自动重试')
   }
   throw e
  }finally{check.disabled=false}
 })
}
