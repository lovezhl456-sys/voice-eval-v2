import {api,modal,$,button,esc,dialog,busy,toast,chip} from '../ui.js'
import {tails,intents,ms} from './jobs.js'
import {alignByTime,changes} from './match.js'
import {compareText} from '../shared/transcript.js'
import {transcriptCard} from './transcript/card.js'

export const wordText=v=>(v.words||[]).filter(w=>Number.isInteger(w.start)&&Number.isInteger(w.end)&&w.end>w.start)
 .map(w=>[w.start,w.end,w.word].join(' ')).join('\n')

export function pointSummary(item){
 return [intents[item.intent]||'未判含义',tails[item.tail]||'未判句尾',
  item.endScore!=null?'句末分数 '+item.endScore.toFixed(3):'',
  item.overlapMs!=null?'重叠 '+item.overlapMs+' ms':'无对侧证据'].filter(Boolean).join(' · ')
}

export function pauseCard(g,i){
 return `<div class="pauseRow"><b>${g.start}–${g.end} ms</b>
  <span class="small">停顿 ${g.end-g.start} ms${g.score!=null?' · 句末 '+g.score.toFixed(3):''}</span>
  <div class="buttons">${button('prefix:'+i,'听至此处','ear','text')}${button('after:'+i,'听前后文',null,'text')}${button('gap:'+i,'标为等待点',null,'secondary')}</div></div>`
}

const labels={missing:'无对应片段',complex:'拆分或合并',time:'边界偏移',text:'转写差异',close:'接近'}
const shift=(what,n)=>what+(n===0?'一致':(n>0?'晚 ':'早 ')+Math.abs(n)+' ms')
const partName=(x,i)=>`${i+1} · ${ms(x.startMs)}–${ms(x.endMs)} · ${esc((x.text||'无转写').slice(0,24))}`

export async function inspectSuggestions(doc,task,view,initial){
 const parts=await api('labels/'+doc.id+'/prelabel/'+task.id)
 if(!view.active())return
 if(!parts.length)throw new Error('还没有生成建议')
 const items=doc.items
 const {matches,unpaired}=changes(parts,items)
 const issues=matches.flatMap((m,i)=>m.type==='close'?[]:[i])
 const extra=unpaired.length?button('extraPart','未配对建议 · '+unpaired.length,null,'text'):''
 const newDraft=view.index>=items.length
 const nav=items.map((p,i)=>`<option value="${i}">${labels[matches[i].type]} · ${partName(p,i)}</option>`).join('')
 dialog('对照机器建议',`<div class="compareGuide">
   <div class="spread"><b>v${doc.version} · 已存 ${items.length} 段，${issues.length} 处需对照</b>
    <div>${extra}${issues.length?button('nextChange','下一处差异','arrow','text'):''}</div>
   </div>
   <p class="small">按声音重合范围配对。文字变化、边界相差至少 100 ms、拆并或无交集会提示复听。${task.state&&task.state!=='COMPLETED'?'这次预标尚未完成。':''}</p>
  </div>
  <div class="labelCompare">
   <section><label>机器片段<select id="compareItem">${parts.map((p,i)=>`<option value="${i}">${partName(p,i)}</option>`).join('')}</select></label>
    <div id="compareBody"></div></section>
   <section><label>标注片段<select id="compareAnchor">${nav}${newDraft?`<option value="${items.length}">当前新增片段</option>`:''}</select></label>
    <div id="compareCurrent"></div></section>
  </div><div id="compareSignal" role="status"></div>
  <p class="small">采用建议仅填入表单，审核状态退回待核。${view.old?'当前查看历史版本，只能复听。':'保存时请选择相应的确认用途。'}</p>`,'listen')
 const picker=$('#compareItem'),anchor=$('#compareAnchor')
 anchor.value=String(view.index)
 if(!items.length)anchor.disabled=true
 const slot=alignByTime(parts,view.values()).at
 picker.value=String(Number.isInteger(initial)&&parts[initial]?initial:slot)
 modal.addEventListener('close',view.listen.stop,{once:true})
 function hook(key,fn){
  const b=modal.querySelector('[data-act="'+key+'"]')
  if(b)b.onclick=()=>busy(b,fn)
 }
 function draw(){
  view.listen.stop()
  const now=view.values(),pos=+picker.value,p=parts[pos]
  const current=alignByTime(parts,now)
  const intersection=Math.min(+now.endMs,p.endMs)-Math.max(+now.startMs,p.startMs)
  const warning=!(intersection>0)||current.at!==pos||current.count>1||matches[view.index]?.type==='complex'
  const glyph=compareText(p.text,now.text)
  const original=view.old?'历史版本':view.dirty()||view.index>=items.length?'当前草稿':'已存标注'
  const valid=(p.words||[]).filter(w=>w.start>=+now.startMs&&w.end<=+now.endMs)
  const skip=(p.words||[]).length-valid.length
  $('#compareBody').innerHTML=`<div class="labelRule"><b>${esc(task.algorithm||'本机建议')} · 来源 v${esc(task.baseVersion)}</b>
    <p>${p.startMs}–${p.endMs} ms</p><p class="compareText">${glyph.left}</p>
    <p class="small">${esc(pointSummary(p))}</p>${p.risks?.length?`<p class="small">${esc(p.risks.join('、'))}</p>`:''}
    <details><summary>${p.words?.length||0} 个试听位置</summary><pre>${esc(wordText(p))}</pre></details></div>
    ${button('playSuggestion','试听建议','play','text')}${transcriptCard(p)}`
  $('#compareCurrent').innerHTML=`<div class="labelRule"><b>${original} · v${doc.version}</b>
   <p>${esc(now.startMs)}–${esc(now.endMs)} ms</p><p class="compareText">${glyph.right}</p>
   <p class="small">${esc(intents[now.intent]||'待判')} · ${esc(tails[now.tail]||'待判')}</p></div>
   ${button('playCurrent','试听标注','play','text')}${button('playBoth','听前后文','ear','text')}`
  const marks=[!(intersection>0)?chip('无重叠 · 仅邻近','amber'):current.at!==pos?chip('手选了其他机段','amber'):
    current.count>1?chip('对应 '+current.count+' 个机段','amber'):matches[view.index]?.type==='complex'?chip('机段跨多段标注','amber'):chip('按时间配对','green'),
    glyph.changed?chip(glyph.sensitive?'含数字或否定词差异':'文字有变化','amber'):chip('文字一致'),
    Number.isFinite(+now.startMs)&&Number.isFinite(+now.endMs)?
     '机段'+shift('起点',p.startMs-now.startMs)+'，'+shift('终点',p.endMs-now.endMs):'核对时间']
  $('#compareSignal').innerHTML=`<div class="compareMarks">${marks.join(' ')}</div>
   ${view.old||view.blocked()?view.blocked()?'<p>先核对未提交的旧草稿，再采用建议。</p>':'':`
   ${skip?`<p class="small">只采用转写时会保留原有边界，不能带入 ${skip} 个越界或未定位的词时间。</p>`:''}
   <div class="buttons">
    ${button('take:time','采用边界')+button('take:text','采用转写及词时间')+button('take:meaning','采用意图和句尾')}
    ${p.alternative?button('take:alternate','采用对照文字'):''}
    ${button('take:all','整段填入当前表单',null,'primary')+button('take:append','作为新片段','add','text')}
   </div>`}`
  hook('playSuggestion',()=>view.listen.seek(p.startMs,p.endMs,doc.track))
  hook('playCurrent',()=>view.listen.seek(+now.startMs,+now.endMs,doc.track))
  hook('playBoth',()=>view.listen.seek(Math.max(0,Math.min(+now.startMs,p.startMs)-480),Math.min(doc.durationMs,Math.max(+now.endMs,p.endMs)+480),doc.track))
  for(const b of modal.querySelectorAll('[data-act^="take:"]')){
   b.onclick=()=>{
    const type=b.dataset.act.split(':')[1]
    if(!view.active()||view.blocked())return
    const blank=(type==='text'||type==='all')&&now.text?.trim()&&!p.text?.trim()
    if(type!=='append'&&(warning||blank||view.dirty())&&!window.confirm((warning?'两段并非一一对应。':'')+
      (blank?'机器没有转写，采用后将清空这段文字。':'')+'将替换表单中的对应字段。继续采用这条建议吗？'))return
    modal.close()
    const alternative=type==='alternate'
    if(view.use(alternative?{...p,text:p.alternative,words:[]}:p,alternative?'text':type,task.id,pos))
      toast(alternative?'已填入对照文字，词时间需重新核对':'已填入待审核表单，请核对后保存')
   }
  }
 }
 function choose(i){
  if(!view.active())return
  if(i!==view.index)view.select(i)
  anchor.value=String(i);picker.value=String(alignByTime(parts,view.values()).at);draw()
 }
 hook('nextChange',()=>choose(issues.find(i=>i>view.index)??issues[0]))
 hook('extraPart',()=>{picker.value=String(unpaired.find(i=>i>+picker.value)??unpaired[0]);draw()})
 picker.onchange=draw;anchor.onchange=()=>choose(+anchor.value);draw()
}
