import {link,esc} from '../../ui.js'
import {continuation} from '../continuation.js'
import {deskRoute,sourceLabel} from './panel.js'

// 从话轮的原始事件定位，缺失时不推测。只有相同句末才联动两次播放。
export function listenTools(r,x,d,source){
 if(!d?.a&&!d?.b)return ''
 const lanes=[x.a,x.b].map((t,i)=>{
  if(!t?.mixed)return ''
  const p=continuation(t.result),side=i?r.candidate:'A'
  const cue=(ms,label)=>Number.isFinite(ms)?`<button type="button" data-cue="${ms}" data-col="${i}">${label} ${(ms/1000).toFixed(2)}s</button>`:''
  const heard=t.result?.events?.find(e=>e.type==='output.first')?.ms
  return `<div class="ivaLane"><b>${esc(side)}</b>${sourceLabel(d,i?'b':'a')}
   ${cue(p?.start,'停顿')}${cue(p?.until,'续说')}${cue(p?.end,'句末')}${cue(heard,'起声')}
   ${p?.continued&&!p.reheard?'<small>未见整句复核记录</small>':''}</div>`
 }).join('')
 return `<div class="ivaPair">${lanes}<div class="spread"><small>${source==='assisted'?'AI 辅助观察 · 未写入人工意见':'人工意见与确定无声'}　点击听点从前 300 ms 合听</small>
 ${link(deskRoute(r,x),'进入回答复核','ear','primary')}</div></div>`
}
export function bindTools(modal){
 for(const b of modal.querySelectorAll('[data-cue]')){
  b.onclick=async()=>{
   const a=modal.querySelectorAll('.column')[+b.dataset.col]?.querySelector('audio')
   if(!a)return
   a.currentTime=Math.max(0,Number(b.dataset.cue)/1000-.3)
   try{await a.play()}catch{if(a.isConnected){const error=modal.querySelector('#error');error.hidden=false;error.textContent='这段录音暂时无法播放，请检查原声。'}}
  }
 }
}
