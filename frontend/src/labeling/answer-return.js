import {api,button,link,esc,toast} from '../ui.js'
import {merge,route,summary,machine,altStatus} from '../analysis/answers/data.js'
import {checkTask,generic,missedDetail,withdrawal} from '../analysis/answers/quality.js'
import {continuation,reviewEnd} from '../analysis/continuation.js'

// 路由只承载索引。重读实播依据后，把本通的相对位置换算为原始录音上的绝对位置。
export async function readReturn(annotation,anchor){
 const [,job,slot,run]=anchor.split('~')
 const {scan,take,side,unique,history}=await api('answers/origin',{job,slot,run,annotation})
 const v={id:run,scan,take,side}
 merge([v],history)
 const source=scan.source,cue=continuation(take.result)
 const problem=[]
 const edge=reviewEnd(take.result)
 if(edge!=null)problem.push('原声 '+(source.fromMs+edge)+' ms 后仍有声音，请核对续说终点和选区')
 if(take.result?.verdict==='EARLY')problem.push(cue?.stage==='speech'?'续说时抢答':cue?.stage==='pause'?'停顿内抢答':'抢答')
 if(withdrawal(v))problem.push('撤回后未接话')
 else if(take.result?.verdict==='SILENT')problem.push('观察窗内无声')
 if(take.result?.verdict==='LATE')problem.push('接话迟')
 if(checkTask(v))problem.push('请先确认是否需要实答')
 else if(v.human?v.human.decision==='OFF_TOPIC':[machine(v),altStatus(v)].includes('OFF_TOPIC'))problem.push('核对回答是否换了对象或话题')
 else if(missedDetail(v))problem.push('复核后半句和遗漏的限定')
 else if(generic(v))problem.push('核对是否只有应声')
 if(scan.cut)problem.push('录音末尾可能不完整')
 if(scan.assistant?.maxGapMs>=1000)problem.push('回答中途有长空白')
 if(v.conflict)problem.push('两路初筛有分歧')
 if(!problem.length)problem.push('核对问题对象和实际回应')
 const span=cue?{point:source.fromMs+cue.start,until:source.fromMs+cue.until,end:source.fromMs+cue.end}:null
 const issue=problem.join('、')
 const note='[回答复核 '+side+' · 原标注 v'+source.version+' · 片段 '+(source.index+1)+'] '+issue+
  (span?'。原声停顿 '+span.point+'–'+span.until+' ms，续说核对至 '+span.end+' ms':'。原声选区 '+source.fromMs+'–'+source.toMs+' ms')+
  '。请听原声确认。'
 const point=v.human?.checklist?.point
 return {anchor,scan,source,span,unique,side,issue,edge:edge!=null,note:note+(point?'\n复查要点　'+point:''),point,back:route(job,slot,run),status:summary(v),
  basis:JSON.stringify([scan.evidence,v.human?.version,v.complete?.id,v.other?.id,unique])}
}

function reason(doc,r){
 if(!r.unique)return '这个用例有多个标注来源，请先在关联用例中核对版本。'
 if(r.source.version!==doc.version)return '原用例来自 v'+r.source.version+'，当前已到 v'+doc.version+'。仅可回查，不套用到新版。'
 if(doc.allowed||!['evaluation','dev','holdout'].includes(doc.split))return '这份录音不允许回填评测草稿。'
 const v=doc.items[r.source.index]
 if(!v||v.action!==r.scan.action||r.source.fromMs>v.startMs||r.source.toMs>doc.durationMs||
   (r.span&&(r.span.point!==v.endMs||r.span.until!==v.untilMs||r.span.end>r.source.toMs)))return '原声位置与用例不一致，请先核对来源。'
 return ''
}

export function returnCard(doc,r){
 if(!r)return ''
 const disabled=reason(doc,r)
 const s=r.source
 const point=r.span?' · 停顿 '+r.span.point+'–'+r.span.until+' ms':''
 return `<section class="qCallout qSource" id="answerReturn"><div>
  <b>回答复核 · ${esc(r.side)} 版 · ${esc(r.status)}</b>
  <p>${esc(r.issue)}${point}。原声选区 ${s.fromMs}–${s.toMs} ms</p>
  ${r.point?'<p>复查要点　'+esc(r.point)+'</p>':''}
  <small>${esc(disabled||'只在原备注后追加复查提示。请复听后确认时序，保存前不会修改原标注。')}</small>
  </div><div class="buttons">${link(r.back,'回到原回答','back','text')}
  ${disabled?link('labels/'+doc.id+'/'+s.version+'~'+s.index,'查看原版本'):button('hearReturn','听问题位置','ear')+button('applyReturn','填入复查草稿',null,'primary')}</div>
 </section>`
}

export function bindReturn(doc,r,{on,listen,select,active}){
 if(!r||reason(doc,r))return
 const {source,span}=r,v=doc.items[source.index]
 on('hearReturn',()=>listen.seek(Math.max(source.fromMs,(r.edge?span.end:span?.point??v.startMs)-650),
  r.edge?source.toMs:Math.min(source.toMs,(span?.end??v.endMs)+550),doc.track))
 on('applyReturn',async()=>{
  const [current,newest]=await Promise.all([api('labels/'+doc.id),readReturn(doc.id,r.anchor)])
  if(!active())return
  if(current.data.version!==doc.version||newest.basis!==r.basis||reason(current.data,newest))
   throw Error('标注或复听依据已有新版本，请刷新后核对。未改动草稿')
  const edit=select(source.index)
  if(edit.dirty())throw Error('当前片段已有草稿，请先处理。没有覆盖之前的输入')
  const notes=[v.notes,r.note].filter(Boolean).join('\n')
  if(notes.length>1200)throw Error('原备注较长，追加会超出 1200 字。请先保留需要的内容')
  edit.fill({notes,status:'pending',reviewBy:'assisted'})
  edit.form.querySelector('#noteFields').open=true
  const field=edit.form.elements.notes
  field.focus()
  field.setSelectionRange(notes.length,notes.length)
  toast('只填入了复查草稿。请按原声核对，再确认并保存')
 })
}
