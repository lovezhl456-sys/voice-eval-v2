import {app,button} from '../ui.js'

export const localButton=()=>app.admin&&app.localRecognition?button('localAsr','本机识别器','ear','text'):''
export const localOnly=t=>t?.kind==='LOCAL_ASR'
export const localHint='仅使用已确认的原声选区和语种，不读参考或指令。与预标共用识别器时，请独立复核原话。'
export function localReason(samples,mode,assessment){
 if(!app.admin)return '请先验证管理权限'
 if(!app.localRecognition)return '本机离线引擎未连接'
 if(mode!=='DIRECT')return '本机原话识别仅支持直接回放'
 if(samples.some(x=>x?.labelScope!=='ASR'))return '本机识别器仅支持标注生成的原话识别题'
 if(assessment==='TIMING')return '识别题没有时序成绩，请选内容与时序'
 return ''
}
