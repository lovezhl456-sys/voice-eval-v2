import {api,requestId,esc,button,chip,date,modal,fail} from '../ui.js'
import {root} from './forms.js'

const state={QUEUED:'排队中',RUNNING:'正在复判',COMPLETED:'完成',SKIPPED:'跳过',INTERRUPTED:'已中断',FAILED:'失败'}
function record(entry){
 const r=entry.result
 return `<section class="qCallout">
  <b>${entry.context==='PREFIX'?'只听至判断点':'完整授权窗口'}</b>　${chip(state[entry.state])}
  <p>${date(entry.created)} · ${entry.engine==='local'?'本机模型':'基础分段'} · ${esc(entry.notice)}</p>
  ${r?`<p>截取原声 ${r.fromMs}–${r.toMs} ms · ${esc(r.algorithm)} · ${esc(r.revision?.slice(0,12))}</p>
  ${r.items.map(v=>`<div class="qCheckItem"><b>${r.fromMs+v.startMs}–${r.fromMs+v.endMs} ms</b>
    ${v.endScore!=null?' · 句尾分数 '+v.endScore.toFixed(3):''}${v.overlapMs!=null?' · 重叠 '+v.overlapMs+' ms':''}
    <p>${esc(v.text||'未取得转写')}</p>
    ${v.pauses.map(g=>`<p>停顿 ${g.start+r.fromMs}–${g.end+r.fromMs} ms${g.score!=null?' · 句尾分数 '+g.score.toFixed(3):''}</p>`).join('')}
    <small>${esc(v.risks.join(' · '))}</small></div>`).join('')}`:''}
 </section>`
}
export function rechecks(row,info){
 const host=modal.querySelector('#recheckBody'),url=root+'rechecks/'+row.id
 let timer=0
 async function draw(){
  clearTimeout(timer)
  const r=await api(url)
  if(!host.isConnected)return
  const pending=r.entries.some(e=>['QUEUED','RUNNING'].includes(e.state))
  const name=r.available?'本机复判':'基础分段'
  host.innerHTML=`<p class="small">仅处理本次复核窗口，不传原意见。多次复判不增加人工票数。${r.available?'':'当前无法调用语音模型，只可核对有声区间。'}</p>
   ${row.state==='CONFLICT'&&!pending?`<div class="buttons">${info.subject==='TURN'?button('qPrefix',name+' · 听至判断点','ear'):''}
   ${button('qFull',name+' · 完整窗口','wave')}</div>`:''}
   ${r.entries.map(record).join('')||'<p class="small">尚未发起复判。</p>'}`
  for(const b of host.querySelectorAll('button'))b.onclick=async()=>{
   if(host.inert)return
   host.inert=true
   try{
    await api(url,{context:b.dataset.act==='qPrefix'?'PREFIX':'FULL',engine:r.available?'local':'basic',requestId:requestId()})
    if(host.isConnected)await draw()
   }catch(err){fail(err)}finally{host.inert=false}
  }
  if(pending)timer=setTimeout(()=>draw().catch(fail),1200)
 }
 modal.addEventListener('close',()=>clearTimeout(timer),{once:true})
 draw().catch(fail)
}
