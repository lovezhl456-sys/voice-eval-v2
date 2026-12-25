import {app,chip} from '../ui.js'

export const reviewBy={manual:'本人复核',assisted:'AI 辅助复核',reference:'依据原集'}

export function labelScopes(ids){
 const samples=new Set(ids)
 const labels=app.samples.filter(s=>samples.has(s.id)&&s.fromLabel)
 const recognition=new Set(labels.filter(s=>s.labelScope==='ASR').map(s=>s.id))
 return {recognition,onlyText:recognition.size>0&&recognition.size===samples.size,
  timing:labels.length>recognition.size,any:!!labels.length}
}

// 只解释批次已经选择的口径，基线补跑与新采集可使用不同版本。
export function ruleNote(rules,samples,history=false){
 if(!samples?.length)return ''
 const {recognition,timing,any}=labelScopes(samples)
 if(!any)return ''
 const asr=recognition.size?`<p class="labelRuleVersion">${chip('原话识别','blue')} 仅核对最终识别文字，不计首声。缺少终稿需复听。数字写法有差异时保留原判。</p>`:''
 if(!timing)return asr
 const code=rules||'版本未登记'
 const note=rules==='audio-9.2'?'等待题按选定范围核对续说。只对加测接话的题检查句末后 3 秒内是否应答。打断和附和结合实播与声音判断。':
  rules==='audio-9.1'?'等待仅查指定停顿，打断和附和按开口前一帧判断。'+(history?'原判会保留，可用「时序复核」对照新版。':'沿用旧基线时保留此规则。要按新版比较两方，请重新采集基线。'):
   '原始时序规则见任务记录。'
 return asr+`<p class="labelRuleVersion">${chip(code,rules==='audio-9.2'?'blue':'amber')} ${note}</p>`
}
