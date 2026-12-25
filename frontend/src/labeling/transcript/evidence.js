import {esc,link,chip,player,fail} from '../../ui.js'
import {compareText} from '../../shared/transcript.js'

export const sameMiss=r=>r.different&&r.crossCheck==='agree'
const describe=r=>r.crossCheck==='agree'?'两路识别一致':r.crossCheck==='different'?'两路有分歧':'没有完整对照'

function detail(row){
 if(!row)return '<p class="small">当前没有符合条件的录音。</p>'
 const record=row.sourceVersion?link('labels/'+row.id+'/'+row.sourceVersion,'回查当时标注 v'+row.sourceVersion,'ear','text'):
  link('labels/'+row.id,'回查标注','ear','text')
 const header=`<div class="spread"><b>${esc(row.title)}</b>${record}</div>`
 if(!row.track)return header+`<p class="warn">${esc(row.notice)}</p>`
 const pair=compareText(row.reference,row.prediction)
 const warning=row.notation?'数字可以逐位对应，严格比较仍保留写法差异。':
  pair.sensitive&&row.different?'差异涉及数字或否定表达，请核对读法和原意。':''
 const hint=row.failure||row.notice||[row.caution,warning,sameMiss(row)?'两路一致仍可能听错，原集文字也可能有出入。':''].filter(Boolean).join(' ')
 const jumps=row.starts.length>1?row.starts.map((ms,i)=>`<button type="button" data-at="${ms}" class="text">第 ${i+1} 段 · ${(ms/1000).toFixed(2)} 秒</button>`).join(''):''
 return header+`<div class="asrInput">原声 · ${(row.duration/1000).toFixed(2)} 秒${player(row.track,'整段客户原声')}</div>
  ${jumps?`<div class="buttons refJumps"><small>跳到预标位置</small>${jumps}</div>`:''}
  <div class="textPair"><div class="pairIntro">${chip(describe(row),row.crossCheck==='agree'?'blue':'')}${row.summary?esc(row.summary):row.different?'原文与预标有差异':'忽略标点等差异后与原集相符'}</div>
  <div><small>原集</small><span>${pair.left}</span></div>
  <div><small>预标</small><span>${pair.right}</span></div></div>
  ${hint?`<p class="asrNote">${esc(hint)}</p>`:''}`
}

export function showEvidence(body,row){
 body.querySelector('audio')?.pause()
 body.innerHTML=detail(row);body.scrollTop=0
 const audio=body.querySelector('audio')
 if(audio){audio.preload='metadata';audio.load()}
 body.onclick=e=>{
  const b=e.target.closest('[data-at]'),audio=body.querySelector('audio')
  if(!b||!audio)return
  audio.currentTime=Math.max(0,Number(b.dataset.at)/1000-.3)
  audio.play().catch(e=>{if(audio.isConnected&&e.name!=='AbortError')fail(e)})
 }
}
