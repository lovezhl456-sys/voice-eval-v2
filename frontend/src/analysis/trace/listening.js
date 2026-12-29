import {switchTrace} from '../../shared/position.js'
import {api,esc,outcomes,millis,toast} from '../../ui.js'
import {group,merge,recognizer} from '../answers/data.js'
import {continuation} from '../continuation.js'
import {sec} from './events.js'

// 抢答题没有常规首声耗时，优先使用同一份已存续说边界。无需估算早答时间。
export function anchor(result){
 if(!result||result.turns?.length>1)return null
 const end=result.turns?.[0]?.endMs||continuation(result)?.end
 return Number.isSafeInteger(end)&&end>0?end:null
}

export function cueBar(events){
 const names={'label.criterion':'标注起点','label.continuation':'客户续说','turn.end':'计时句末',
 'label.early':'抢答','output.first':'实播起声','play.clear':'清空待播','realtime.gate.open':'放行',
 'realtime.gate.continued':'继续听'}
 const picks=events.filter(e=>Number.isFinite(e.ms)&&Object.hasOwn(names,e.code))
 if(!picks.length)return ''
 return '<div class="traceCues">'+picks.slice(0,12).map(e=>
  `<button type="button" data-jump="${e.id}">${names[e.code]} <b>${sec(e.ms)}</b></button>`).join('')+'</div>'
}

export async function peerTools(c,page,alive,player){
 const root=page.querySelector('#tracePeer')
 if(!root||!c.job)return
 try{
  const requested=new URLSearchParams(location.hash.split('?')[1]).get('vs')
  const slot=/^[B-E]$/.test(c.slot)?c.slot:/^[B-E]$/.test(requested)?requested:'B'
  const query=new URLSearchParams({candidate:slot,sample:c.sample,round:c.roundNo})
  const rows=await api('jobs/'+encodeURIComponent(c.job)+'/peer?'+query)
  if(!alive())return
  const row=rows.find(x=>x.a?.id===c.id||x.b?.id===c.id)
  if(!row?.a?.result||!row.b?.result)return
  const other=row.a.id===c.id?row.b:row.a
  const current=anchor(c.result),next=anchor(other.result)
  // 只用原报告同一题次的相同冻结输入和已知的单轮计时句末。非同源不按绝对时刻硬对齐。
  const aligned=current!=null&&current===next&&!!row.fingerprint
  const label=other===row.a?'A':slot
  root.innerHTML=`<span>${label} 版 · ${esc(outcomes[other.result.verdict]||'未判')} ${other.result.firstMs!=null?'· '+millis(other.result.firstMs):''}</span>
   <button type="button" class="text">切到 ${label} 版${aligned?'同一听点':'独立复听'} ↗</button>`
  root.querySelector('button').onclick=()=>{
   const target=player.position(),within=target<other.result.durationMs
   if(!aligned||!within)toast('两侧没有可用的相同听点，按各自记录查看。')
   const opts=new URLSearchParams({vs:slot,rate:String(page.querySelector('#traceRate').value)})
   if(aligned&&within)opts.set('ms',String(target))
   switchTrace('trace/'+other.id+'/1?'+opts)
  }
 }catch{
  if(alive())root.textContent='对照版本暂不可用，可从原报告核对。'
 }
}

// 既有整段转写只跟随声道的有效区间，不对没有时间戳的字句强行定位。
export async function texts(c,root,alive,player){
 const container=root.querySelector('#traceWords')
 if(!container)return
 try{
  // 音轨复验与已保存的转写并行读取。merge 按本次证据摘要过滤旧文字。
  const [scans,history]=await Promise.all([api('answers/scan',[c.id]),api('answers/status',[c.id])])
  if(!alive())return
  const pair=group({rows:[{sample:c.sample,round:c.roundNo,a:c}],names:{}},'B',scans)[0]
  const v=pair.versions[0]
  merge([v],history)
  const rows=[]
  for(const [lane,name] of [['customer','客户'],['assistant','助手']]){
   const t=v.complete?.result?.[lane]?.text
   if(!t)continue
   const s=v.scan[lane]
   const at=Number.isFinite(s?.firstMs)?s.firstMs:null
   rows.push(`<div class="traceWords" data-start="${at??''}" data-end="${s?.lastMs??''}">
    <button type="button" ${at===null?'disabled':''}>${name}</button><div>${esc(t)}</div></div>`)
  }
  if(!rows.length){container.textContent='没有已保存的转写。原始事件和音轨仍可查看。';return}
  container.innerHTML=rows.join('')+'<small>已有 '+esc(recognizer(v.complete))+' 整轨转写 · 高亮仅指首末有声范围，区间内可能有停顿</small>'
  const controls=Array.from(container.querySelectorAll('.traceWords'))
  for(const line of controls)line.querySelector('button').onclick=()=>player.set(Math.max(0,+line.dataset.start-300),true)
  const audio=root.querySelector('audio')
  function highlight(){
   const ms=player.position()
   for(const line of controls){
    const active=line.dataset.start!==''&&ms>=+line.dataset.start&&ms<+line.dataset.end
    if(line.classList.contains('atTime')!==active)line.classList.toggle('atTime',active)
   }
  }
  audio?.addEventListener('timeupdate',highlight)
  highlight()
 }catch{if(alive())container.textContent='未能加载已有转写，可直接核对录音。'}
}
