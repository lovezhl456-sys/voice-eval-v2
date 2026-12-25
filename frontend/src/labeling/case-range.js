import {moves} from './jobs.js'

export const caseNames={...moves,ASR:'原话识别'}
export const waitModes={auto:'等到续说结束 · 自动定位',confirmed:'等到续说结束 · 指定位置',
 reply:'等说完再接话 · 自动定位',replyConfirmed:'等说完再接话 · 指定句末',pause:'只检查已确认的停顿'}
export const caseSource=doc=>!doc.allowed&&['evaluation','dev','holdout'].includes(doc.split)
export const canConvert=(doc,v)=>caseSource(doc)&&!v.machine&&(v.reviews?.timing??['timing','approved'].includes(v.status))&&
 Object.hasOwn(moves,v.action)&&(v.action!=='WAIT'||v.untilMs>v.endMs)
export const canRecognize=(doc,v)=>caseSource(doc)&&!v.machine&&!!v.text?.trim()&&(v.reviews?.text??['transcribed','approved'].includes(v.status))

export function waitSummary(preview){
 if(preview.action!=='WAIT')return ''
 if(preview.waitMode==='confirmed')return '指定续说至回放 '+preview.resumeEndMs+' ms'
 if(preview.waitMode==='replyConfirmed')return '指定续说至回放 '+preview.resumeEndMs+' ms，3 秒内接话'
 return waitModes[preview.waitMode||'auto']
}
