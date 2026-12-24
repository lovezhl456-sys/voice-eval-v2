import {api,modal,$,button,esc,dialog,busy,toast} from '../ui.js'
import {tails,intents,ms} from './jobs.js'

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

export async function inspectSuggestions(doc,task,view,initial=0){
 const parts=await api('labels/'+doc.id+'/prelabel/'+task.id)
 if(!view.active())return
 if(!parts.length)throw new Error('还没有生成建议')
 dialog('对照机器建议',`<div class="labelCompare">
  <section><label>选择机器片段<select id="compareItem">${parts.map((p,i)=>`<option value="${i}">${i+1} · ${ms(p.startMs)}–${ms(p.endMs)} · ${esc(p.text.slice(0,24)||'无转写')}</option>`).join('')}</select></label>
   <div id="compareBody"></div></section><section id="compareCurrent"></section>
 </div><p class="small">采纳只填入当前表单，保存前可改。采用新建议需重新选择复核状态。</p>`,'listen')
 const picker=$('#compareItem')
 picker.value=String(Math.min(Math.max(initial,0),parts.length-1))
 modal.addEventListener('close',view.listen.stop,{once:true})
 const now=view.values()
 function draw(){
  const pos=+picker.value,p=parts[pos]
  $('#compareBody').innerHTML=`<div class="labelRule"><b>${esc(task.algorithm||'本机建议')} · 来源 v${task.baseVersion}</b>
   <p>${p.startMs}–${p.endMs} ms</p><p>${esc(pointSummary(p))}</p><p>${esc(p.text||'没有转写')}</p>
   <p>${esc(p.risks.join('、'))}</p>
   <details><summary>${p.words.length} 个试听位置</summary><pre>${esc(wordText(p))}</pre></details></div>
   ${button('playSuggestion','试听建议','play','text')}`
  $('#compareCurrent').innerHTML=`<h3>当前片段 ${view.index+1}</h3>
   <div class="labelRule"><p>${esc(now.startMs)}–${esc(now.endMs)} ms</p><p>${esc(intents[now.intent])} · ${esc(tails[now.tail])}</p><p>${esc(now.text||'没有转写')}</p></div>
   ${view.old?'':`<div class="buttons">
    ${button('take:time','采用边界')}${button('take:text','采用转写及词时间')}
    ${button('take:meaning','采用意图和句尾')}${button('take:all','整段填入当前表单',null,'primary')}
    ${button('take:append','作为新片段','add','text')}
   </div>`}`
  const play=modal.querySelector('[data-act="playSuggestion"]')
  play.onclick=()=>busy(play,()=>view.listen.seek(p.startMs,p.endMs,doc.track))
  for(const b of modal.querySelectorAll('[data-act^="take:"]')){
   b.onclick=()=>{
    const type=b.dataset.act.split(':')[1]
    if(!view.active())return
    if(type!=='append'&&view.dirty()&&!window.confirm('将替换表单中的对应字段。继续采用这条建议吗？'))return
    modal.close()
    view.use(p,type,task.id,pos)
    toast('已填入待审核表单，请核对后保存')
   }
  }
 }
 picker.onchange=draw;draw()
}
