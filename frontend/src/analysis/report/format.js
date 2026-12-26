import {chip,millis,outcomes,state} from '../../ui.js'
import {recognitionLine} from '../recognition.js'

export const changes={REGRESSED:'退步',FIXED:'修复',STABLE:'保持',BOTH:'仍需改进',UNKNOWN:'证据不足',NONE:'—'}
export const labels={OK:'听感通过',ISSUE:'有问题',UNSURE:'待确认'}
export const outcome=t=>!t?'—':t.result?chip(outcomes[t.result.verdict]||'待复核',['PASS','TIMELY'].includes(t.result.verdict)?'green':t.result.verdict==='ERROR'?'red':'amber'):state(t.status)
export const change=x=>chip(changes[x],x==='REGRESSED'?'red':x==='FIXED'?'green':'')
export const regression=r=>r.change==='REGRESSED'
export const pending=r=>regression(r)&&!r.b?.review
export const side=r=>r.b||r.a
export const fmt=(t,recognition)=>t&&recognition.has(t.id)?recognitionLine(recognition.get(t.id)):t?.result?millis(t.result.firstMs):'—'
