import {esc,chip,link,icon,statuses} from '../../ui.js'
import {compareText} from '../../shared/transcript.js'
import {evidence} from '../gateway.js'
import {reviewEnd} from '../continuation.js'
import {quality,qualityName,changes,checkTask,contentLoss} from './quality.js'
import {explain} from './checklist.js'
import {timingBorder,afterWindow,recognizer,altStatus,opinions,categories,channels,summary,color,outcome,running,resumable,candidate,listenOnly} from './data.js'

const button=(op,name,css='')=>`<button type="button" data-op="${op}" class="${css}">${name}</button>`
const timing=v=>v.take.result?.firstMs==null?outcome(v):outcome(v)+' · '+v.take.result.firstMs+' ms'
const timingRisk=v=>v.scan.required&&['EARLY','LATE','SILENT'].includes(v.take.result?.verdict)
const timingColor=v=>timingRisk(v)?(v.take.result.verdict==='EARLY'?'red':'amber'):''
const label={REPLY:'直接接话',WAIT:'等待后接话',ASR:'识别',CONTINUE:'附和',STOP:'打断'}
const currentText=v=>v.text?.assistant?.text?.trim()
const questionText=v=>v.text?.customer?.text?.trim()
const tail=v=>v.scan.captureEnd==='LIMIT'?'收音到上限':v.scan.cut?'疑似截尾':''
const tone=key=>key==='OFF_TOPIC'?'red':['GENERAL','PARTIAL','UNKNOWN'].includes(key)?'amber':'blue'
const expected=v=>v.scan.action==='WAIT'&&!v.scan.required?'只查等待':label[v.scan.action]||'未定位'
export const slotName=v=>v.name.replace(/ · 本机 · .+$/,'')
export function header(v,archive,job,slot){
 const p=v.pair,s=v.scan
 const source=s.source
 return `<div class="ansPairTitle">
  <div><strong>#${p.n}　${esc(p.title)}</strong><small>${esc(expected(v))} · 第 ${p.round} 遍${p.group&&p.group!==expected(v)?' · '+esc(p.group):''}</small></div>
  <div class="buttons">${archive?(v.counterpart?button('counterpart',s.extended?'同题原窗口':'同题延长版','ghost'):'')+chip('只读实录','blue'):`${source?link('labels/'+source.id+'/'+source.version+'~'+source.index,'原标注',null,'text'):''}
   ${source&&s.required&&s.evidence?link('labels/'+source.id+'/answer~'+job+'~'+slot+'~'+v.id,'带回标注','ear','secondary'):''}
   ${link('labels/timing/'+job+'~'+slot+'~'+v.id,'时序复核',null,'text')}`}</div>
 </div>`
}

function contrast(v){
 if(!v.other)return ''
 const text=v.other.result
 const q=compareText(questionText(v)||'',text.customer.text),a=compareText(currentText(v)||'',text.assistant.text)
 const other=altStatus(v)
 const label=v.conflict?'两路分类有分歧':v.sameJudge?'两路分类相同':other?'内容版本不同':'只对照转写'
 const diff=(name,d)=>d.changed?`<div class="ansDiff"><b>${name}</b><p>${recognizer(v.complete)}　${d.left}</p>
   <p>${recognizer(v.other)}　${d.right}</p></div>`:''
 return `<details class="ansCompare" data-extra="compare${v.side}" ${v.conflict?'open':''}>
   <summary class="${v.conflict?'ansDispute':''}">${label} · ${v.different?'看文字差异':'文字一致'}</summary>
   ${other?`<p>${recognizer(v.other)} · ${esc(categories[other])}　${esc(text.advice.reason)}</p>`:''}
   ${diff('客户',q)}${diff('助手',a)}
   ${q.sensitive||a.sensitive?'<p>含否定或数字等差异，建议复听。</p>':''}
   ${!v.different?'<p>忽略标点、大小写和空格后文字一致。</p>':''}
   ${v.conflict?'<p>'+(v.different?'同一模型读取两种转写后判断不同，请听原声。':'文字相近但分类不同，标点和停顿可能影响判断。请听原声。')+'</p>':''}
  </details>`
}

function column(v,selected,archive){
 const s=v.scan,task=v.task,a=v.complete?.result?.advice
 const listening=v===selected
 const txt=currentText(v)
 const shown=txt||(!s.ready?s.notice:v.text?'转写没有识别到文字，请复听。':running(task)?'正在等待转写。':'本机核对后可查看助手实播转写。')
 const reported=v.take.result?.answer?.trim()
 const edge=reviewEnd(v.take.result)
 const human=v.human
 return `<article class="ansSide ${listening?'isSelected':''}">
  <button type="button" class="ansSpeaker" data-version="${v.side}" aria-pressed="${listening}" title="${esc(v.name)}">
   <b>${v.side}</b><span>${esc(slotName(v))}</span>${s.evidence||listenOnly(v,archive)?'<em>'+icon('play',13)+'复听</em>':''}
  </button>
  <div class="ansMeta">${chip(timing(v),timingColor(v))}${tail(v)?chip(tail(v),'amber'):''}
    ${s.required?chip(qualityName(v),quality(v)==='miss'?'red':quality(v)==='ok'?'blue':''):''}
    ${changes(v)==='lost'?chip('按时且有效 · 退步','red'):changes(v)==='fixed'?chip('按时且有效 · 修复','blue'):''}
    ${s.required&&s.channel!=='BOTH'?chip(channels[s.channel],s.channel==='TEXT_ONLY'?'red':''):''}</div>
  <div class="ansTranscript ${txt?'':'muted'}">${esc(shown)}</div>
  ${edge!=null?`<p class="small ansDispute">标注句末 ${edge} ms 后客户轨仍有声音。请核对尾音、背景声或下一句，原时序待核。</p>`:''}
  ${contentLoss(v)==='suggested'?'<p class="small ansDispute">内容退步线索。A 版两路初筛都认为有回应，这一版提示偏题或遗漏。请对照原声核对。</p>':''}
  ${contentLoss(v)==='confirmed'?'<p class="small ansDispute">单看内容，A 版已确认有效，这一版未有效回应。</p>':''}
  ${checkTask(v)?'<p class="small ansDispute">原声可能是陈述或缺少上文。请先听完整需求，再判断是否应当实答。</p>':''}
  ${a?`<div class="ansVerdict">${chip(recognizer(v.complete)+' · '+categories[a.status],tone(a.status))}<span>${esc(a.reason)}</span></div>`:''}
  ${afterWindow(v)?'<p class="ansProgress">原观察窗内未接话，之后才听到声音。只供复听，保留原时序结论。</p>':''}
  ${timingBorder(v)?`<div class="ansVerdict">${chip('接话临界 · 建议复测','amber')}<span>全通调度最大偏差 ${v.take.result.lagMs} ms，达到与判定边界的差值。偏差时刻不明，原判保留。</span></div>`:''}
  ${contrast(v)}
  ${human?`<div class="ansVerdict">${chip('人工 v'+human.version+' · '+opinions[human.decision],'blue')}<span>${esc(human.note||human.reviewer)}</span></div>`:''}
  ${human?.checklist?`<div class="ansVerdict"><span>${explain(human.checklist)}</span>
   ${human.checklist.cueMs!=null?button('cue-'+v.side,'听复查位置','text'):''}</div>`:''}
  ${v.stale?'<p class="small">当前原声与既有核对记录不一致，已隔离旧依据。</p>':''}
  ${running(task)||resumable(task)?`<p class="ansProgress">${esc(statuses[task.state])}　${esc(task.notice||'等待本机处理')}</p>`:''}
  ${s.evidence&&(!s.ready||s.action==='WAIT'||v.take.result?.verdict==='SILENT'||
     v.take.result?.events?.some(e=>e.type==='realtime.setup'))?evidence(v.take.result):''}
  ${s.evidence?`<details class="ansMore" data-extra="${v.side}"><summary>${reported?'系统返回的文字':'系统未返回文字'} · 录音依据</summary>
   ${reported?'<p>系统文字　'+esc(reported)+'</p>':''}
   <p>助手轨峰值 ${s.assistant.peak} · 有声帧 ${s.assistant.activeMs} ms${s.assistant.tailMs!=null?' · 尾部静音 '+s.assistant.tailMs+' ms':''}。能量检测也可能包含噪音。</p>
   ${s.assistant.maxGapMs!=null?`<p>起声后首秒有声 ${s.assistant.firstSecondActiveMs} ms · 最长内部空白 ${s.assistant.maxGapMs} ms${s.assistant.gapAtMs==null?'':'，从 '+s.assistant.gapAtMs+' ms 开始'}。不计前后静音。</p>`:''}
   <p>${s.extended?'延长收音':'原观察窗'} · 客户选区 ${s.clipMs} ms · 留存总长 ${s.durationMs} ms</p>
   ${v.take.result?.lagMs!=null?`<p>全通调度最大偏差 ${v.take.result.lagMs} ms，不从接话时间中扣减。</p>`:''}
   <p>${esc(v.name)}</p>
  </details>`:''}
  <div class="buttons ansSmall">
   ${v.tasks.length||v.reviews.length?button('history-'+v.side,'记录 '+(v.tasks.length+v.reviews.length),'text'):''}
   ${!archive&&s.evidence?button('review-'+v.side,human?'修订意见':'人工复听','ghost'):''}
   ${!archive&&v.tasks.some(running)?button('pause-'+v.side,'暂停'):''}
   ${!archive&&v.tasks.some(resumable)?button('resume-'+v.side,'继续或重试'):''}
  </div>
 </article>`
}
export function content(v,archive,speech){
 const versions=v.pair.versions
 const texts=versions.map(w=>[w.side,questionText(w)]).filter(x=>x[1])
 const different=new Set(texts.map(t=>t[1])).size>1
 const q=different?texts.map(([side,txt])=>'<p>'+side+'　'+esc(txt)+'</p>').join(''):esc(texts[0]?.[1])
 const checkable=versions.filter(w=>w.scan.ready&&!w.tasks.some(running))
 return `<div class="ansPrompt"><div><small>客户原声${q?'转写':''}</small>
  <p>${q||(v.scan.required?'根据左侧题次复听客户。转写只使用实际投递的客户选区。':esc(v.scan.notice))}</p></div>
  <div class="buttons">${archive?'':`${checkable.length&&speech?button('check','核对本题','secondary'):''}
   ${versions.some(candidate)?button('capture','延长收音','ghost'):''}`}</div>
 </div>
 <div class="ansSides">${versions.map(t=>column(t,v,archive)).join('')}</div>`
}

export function row(pair,current,matching){
 const title=pair.group?pair.title:pair.title.replace(/^.*? · \d+ · /,'')
 return `<div class="ansEntry ${pair===current?.pair?'isOpen':''}" data-pair="${pair.n}">
  <button class="ansEntryTitle" type="button" data-row="${pair.n}" title="${esc(pair.title)}"><span>${String(pair.n).padStart(2,'0')}</span><strong>${esc(title)}</strong>
   <small>${esc(pair.versions[0].counterpart?pair.group:expected(pair.versions[0]))}</small></button>
  <div>${pair.versions.map(v=>`<button type="button" data-take="${esc(v.id)}" aria-pressed="${current===v}" class="${matching.has(v)?'':'ansOutside'}" title="${v.side} · ${esc(timing(v))} · ${esc(summary(v))}">
   <b>${v.side}</b>${timingRisk(v)?chip(outcome(v),timingColor(v)):''}${chip(summary(v),color(v))}${v.scan.cut?'<span class="ansDot" title="疑似截尾或已到收音上限"></span>':''}</button>`).join('')}</div>
 </div>`
}
