import {button,chip,esc} from '../ui.js'
import {reviewBy} from '../shared/label-rules.js'

export function reviewFlags(item){
 if(!item?.reviews)return ''
 const content=[['timing','时序'],['text','转写'],['complete','完整审核']]
  .map(([key,label])=>item.reviews[key]?chip(label+'已确认 · '+(reviewBy[item.reviewSources?.[key]]||'来源未登记'),'green'):chip(label+'未确认')).join('')
 return `<div class="qReviewFlags" aria-label="已确认用途">${content}</div>`
}

const cues={
 CONTINUE:['疑似附和','先听前问，确认助手是否应继续播报。'],
 STOP:['疑似打断','核对是否要求停下或换题，并确认句尾。']
}
export function suggestions(v,editable){
 const cue=Object.hasOwn(cues,v.cue)&&!v.action?cues[v.cue]:null
 const lead=Number.isInteger(v.leadMs)&&v.leadMs<v.startMs
 const window=Number.isInteger(v.textFromMs)&&v.textFromMs<v.startMs
 if(!lead&&!cue&&!window)return ''
 return `<div class="labelAssist">
  ${lead?`<div><strong>可能漏掉开头</strong><span>起点前 ${v.startMs-v.leadMs} ms 有声，建议从 ${v.leadMs} ms 复听</span>
    ${button('listenLead','听开头','ear','text')}${editable?button('useLead','提前起点'):''}</div>`:''}
  ${cue?`<div><strong>${esc(cue[0])}</strong><span>${esc(cue[1])}</span>
   ${editable?button('useCue',v.cue==='CONTINUE'?'填入附和建议':'填入打断建议'):''}</div>`:''}
  ${window?`<small>转写从 ${v.textFromMs} ms 开始，片段从 ${v.startMs} ms 开始。${button('listenText','听转写区间',null,'text')}</small>`:''}
 </div>`
}

export function bindSuggestions(v,track,listen,hook,fill,fields,notify){
 hook('listenLead',()=>listen.seek(Math.max(0,v.leadMs-240),Math.min(v.endMs,v.startMs+720),track))
 hook('listenText',()=>listen.seek(v.textFromMs,v.endMs,track))
 hook('useLead',()=>{
  const undo=+fields.startMs.value===v.leadMs
  fill({startMs:undo?v.startMs:v.leadMs,status:'pending',reviewBy:'assisted'})
  listen.focus(+fields.startMs.value,+fields.endMs.value)
  notify(undo?'已恢复原起点，请核对后再确认':'只改了草稿起点，请复听后再确认')
 })
 hook('useCue',()=>{
  const change=v.cue==='CONTINUE'?{intent:'backchannel',tail:'none'}:{intent:'turn'}
  fill({...change,action:v.cue,untilMs:'',status:'pending',reviewBy:'assisted'})
  notify('建议已填入草稿，请核对意图和句尾后再选择复核状态')
 })
}
