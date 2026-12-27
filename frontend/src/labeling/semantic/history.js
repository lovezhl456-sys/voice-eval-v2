import {esc,dialog,date} from '../../ui.js'
import {request} from './selection.js'
import {dollars,labels} from './evidence.js'

export const fields={intent:'最终意图',subject:'回答对象',conditions:'补充与排除条件',withdrawn:'更正与撤回',key:'必须回答的要点',forbidden:'禁止行为'}
export const textSummary=v=>Object.entries(fields).filter(([k])=>v[k]).map(([k,name])=>'<p><b>'+name+'</b>　'+esc(v[k])+'</p>').join('')+
 '<p>允许必要澄清　'+(v.allowClarify?'是':'否')+'</p>'
export async function historyFor(sourceKey,alive){
 const data=await request('history/'+sourceKey)
 if(!alive())return
 const items=data.versions.map(v=>`<details><summary>人工 v${v.revision} · ${esc(v.reviewer)} · ${date(v.created)} · ${v.rubric?'核对要点 v'+v.rubric:'只核时序'}</summary>
  <p>${v.attempt?'来自第 '+v.attempt+' 次草稿':'手工填写'} · ${esc(v.sample)}</p>
  ${textSummary(v.reference.draft)}${Object.entries(v.reference.anchors).map(([k,hits])=>'<p>'+fields[k]+'　“'+esc(v.reference.draft.quotes[k])+'”　'+hits.map(h=>h.fromMs+' – '+h.toMs+' ms').join('、')+'</p>').join('')}</details>`)
 const tasks=data.attempts.map(t=>`<details><summary>第 ${t.attempt} 次 · ${date(t.created)} · ${t.state==='DONE'?'已起草':esc(labels[t.state])} · ${dollars(t.nanoUsd)}</summary>
  <p>${esc(t.model)} · 版本 ${esc(t.processor)}<br>批次 ${esc(t.batch)}</p>
  <p>输入 ${t.inputTokens??'—'} · 输出 ${t.outputTokens??'—'} · 缓存读取 ${t.cachedTokens??'—'} · 缓存写入 ${t.writtenTokens??'—'}</p>
  ${t.suggestion?textSummary(t.suggestion.draft):''}</details>`)
 dialog('判据版本与模型回执','<div class="semReceipts"><p>选区依据　'+esc(sourceKey)+'</p>'+items.concat(tasks).join('')+'</div>')
}
