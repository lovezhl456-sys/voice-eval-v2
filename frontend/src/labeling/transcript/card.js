import {button,chip} from '../../ui.js'
import {compareText} from '../../shared/transcript.js'

export const needsText=item=>!!item?.alternative&&!item.reviews?.text&&!['approved','transcribed','excluded'].includes(item.status)
export function transcriptCard(v,editable=false){
 if(!v?.alternative)return ''
 const d=compareText(v.text,v.alternative)
 return `<section class="textPair">
   <div class="pairIntro">${chip(v.text?'转写分歧':'仅有对照文字','amber')}
    ${d.sensitive?'<strong>涉及数字或否定表达</strong>':''}<span>同一段原声，两套识别结果，复听后判断。</span></div>
   <div><small>主转写 · Qwen</small><span>${d.left}</span></div>
   <div><small>对照 · SenseVoice</small><span>${d.right}</span></div>
   ${editable?`<div class="pairAct">${button('hearDifference','听转写原声','play','text')+button('alternateDraft','填入对照文字',null,'text')}</div>`:''}
  </section>`
}

export function textCandidates(d){
 return d.items.flatMap((p,index)=>needsText(p)?[{...p,index}]:[])
}
