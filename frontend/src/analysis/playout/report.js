import {app,button,esc,link} from '../../ui.js'
import {download} from '../../shared/export.js'
import {causeText,duration,playout,replyText} from './evidence.js'

// 只按当前原报告内的题次查找，保留同一行两侧。导出用局部序号区分重复引用。
const takes=row=>[row.a,row.b].filter(t=>t?.result)
const matches={
 audioPending:e=>e.total?.pending>0,
 audioCleared:e=>e.total?.cleared>0,
 audioUnknown:e=>!e.total
}
export function audioRows(rows,filter){
 return Object.hasOwn(matches,filter)?rows.filter(r=>takes(r).some(t=>matches[filter](playout(t.result)))):null
}
export function evidenceBar(report,list,filter){
 if(report.scope!=='FIXED'||!report.rows.some(r=>takes(r).some(t=>t.result.trace?.playout||
  t.result.events?.some(e=>e.type?.startsWith('label.capture.')))))return ''
 const visible=new Map()
 for(const row of list)for(const t of takes(row))visible.set(t.id,t.result)
 const measured=[...visible.values()].filter(result=>playout(result).total).length
 const tools=Object.entries({audioPending:'有待播',audioCleared:'有清除',audioUnknown:'待播未知'})
  .map(([k,v])=>button('filter:'+(k===filter?'all':k),v,null,filter===k?'selected':'ghost')).join('')
 return '<div class="po-report"><div><strong>采集与播放</strong> <small>当前 '+measured+' / '+visible.size+
  ' 通有队列计量 · 按原投递去重</small></div><div class="buttons">'+tools+
  button('exportPlayout','脱敏下载','upload','secondary')+'</div></div>'
}
export function audioLink(r,t){
 if(r.scope!=='FIXED'||!t?.result)return ''
 const e=playout(t.result)
 const replay=app?.admin?link('validation/media/call~'+t.id+'?vs='+(r.candidate||'B'),'重放与回归',null,'text po-replay'):''
 if(!e.version&&!e.cause)return replay
 const pending=e.total?.pending
 const text=pending==null?'待播未知':pending?'待播 '+duration(pending):e.total.cleared?'清除 '+duration(e.total.cleared):'待播 0 ms'
 const hint=e.cause==='LIMIT'?'达到上限':e.response==='CANCELLED'?'回答取消':''
 const detail=hint?(hint+(e.response==='UNSEEN'?' · 未见结束':e.response==='ENDED'?' · 已结束':'')):''
 const query=new URLSearchParams({vs:r.candidate||'B'})
 if(e.endMs>0)query.set('ms',String(Math.max(0,e.endMs-1200)))
 const gap=e.version&&e.gaps.length?' · 证据有缺口':''
 return '<small class="po-cell" title="'+esc([causeText(e),replyText(e),...e.gaps].join(' · '))+'">'+
  (detail?'<span>'+detail+'</span>':'')+link('trace/'+t.id+'/1?'+query,text+gap,null,'text po-jump'+(pending?' po-warn':''))+replay+'</small>'
}
export function exportPlayout(report,list){
 const identity=new Map()
 const rows=list.map(r=>({number:r.i+1,round:r.round,
  calls:[r.a,...(report.paired?[r.b]:[])].map((t,k)=>{
   const column=k?report.candidate:'A'
   if(!t?.result)return {column,measurement:null}
   if(!identity.has(t.id))identity.set(t.id,identity.size+1)
   return {column,originalColumn:/^[A-E]$/.test(t.slot)?t.slot:null,delivery:identity.get(t.id),
    referenced:report.scopeAnalysis?.columns[k]?.items?.[r.i]?.reused??null,measurement:playout(t.result)}
  })}))
 download('采集与播放-脱敏',{version:1,scope:'当前筛选题次，投递编号仅在本文件内有效',distinctCalls:identity.size,rows})
}
