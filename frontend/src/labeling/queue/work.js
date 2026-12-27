import {app,$,api,esc,chip,button,link,dialog,rows} from '../../ui.js'

export function stage(r){
 if(r.splitName==='train')return 'training'
 if(!Number(r.usable))return 'other'
 if(r.toConvert>0)return 'convert'
 if(r.timed>0)return 'done'
 if(r.candidates>0)return 'timing'
 if(!r.total)return 'fresh'
 return 'manual'
}
const labels={fresh:'待分段',timing:'待核时序',convert:'待转时序题',done:'时序已出题',training:'训练',manual:'逐段处理',other:'检查用途'}
const focusNames={REPLY:'直接接话',WAIT:'等待',STOP:'停止播报',CONTINUE:'继续播报',ASR:'原话识别'}
const name=r=>r.reply?'等待后接话':focusNames[r.action]||r.action
const time=n=>(n/1000).toFixed(3)+' s'
export function attachRanges(records,list){
 const byId=new Map(records.map(r=>[r.id,r]))
 for(const r of records){r.ranges=[];r.inputRisk=false}
 for(const item of list){
  const record=byId.get(item.annotation)
  if(!record||record.version!==item.version)continue
  record.ranges.push(item)
  if(item.coverage.hints.some(h=>h.region!=='OUTSIDE'))record.inputRisk=true
 }
}
export function status(r){
 const s=stage(r),cs=r.ranges||[]
 const info=s==='done'&&cs.length===1?name(cs[0]):labels[s]
 const selected=cs.flatMap(x=>x.coverage.hints.filter(h=>h.region!=='OUTSIDE'))
 const tag=chip(info,s==='done'?'green':s==='timing'||s==='convert'?'blue':'')
 const note=selected.length?selected.some(x=>x.previous)?'题内 · 回查预标':'题内 · 需复听':
  cs.some(x=>x.coverage.outside>0&&!x.coverage.inside&&!x.coverage.partial)?'题外有余段':cs.length?'查看选区':''
 return tag+(note?button('labelRange:'+r.id,note,null,'text '+(selected.length?'attention':'')):'')
}
export function selectionSummary(items,overflow){
 const counts={}
 for(const r of items)counts[stage(r)]=(counts[stage(r)]||0)+1
 const n=counts.timing||0,comp=items.filter(r=>r.timed>0&&r.usable).length
 const b=$('[data-act="reviewSelected"]')
 b.disabled=!n||overflow
 b.textContent=n?'连续复核 · '+n:'连续复核'
 const compare=$('[data-act="compareMoments"]')
 compare.disabled=!comp||overflow
 const semantic=$('[data-act="semanticSelected"]')
 semantic.disabled=!comp||comp>100
 semantic.textContent=comp?'语义转题 · '+comp:'语义转题'
 semantic.title=comp>100?'最多选 100 份已确认时序的录音':'将本版已核时序的题目带入语义复核'
 $('#labelFocus').disabled=b.disabled
 const panel=$('#labelActionScope')
 panel.hidden=!items.length
 if(!items.length)return
 const reasons=Object.entries(counts).map(([k,v])=>labels[k]+' '+v+' 份').join('　')
 panel.innerHTML=`<b>可连续复核 ${n} / ${items.length} 份</b><span>${reasons}</span><span>${overflow?'单次最多勾选 200 份。':n?'仅带入有待核机器片段且尚未确认时序的录音。':
 counts.done||counts.convert?'已核时序可转题或复用。需追加位置时请进入听音标注。':counts.training?'训练材料只做逐段标注，不能转评测用例。':'没有待核机器片段，请预标或逐段标注。'}</span>`
}
function flags(item){
 const list=item.coverage.hints
 if(!list.length)return '<p>未发现相应提示，仍应按需抽查。</p>'
 return list.slice().sort((a,b)=>Number(a.region==='OUTSIDE')-Number(b.region==='OUTSIDE')).map(h=>
  `<div class="rangeHint">${chip(({INSIDE:'题内',PARTIAL:'跨边界',OUTSIDE:'题外'})[h.region],h.region==='OUTSIDE'?'':'amber')}
   <span>${time(h.startMs)} – ${time(h.endMs)}</span>
   <div>${esc(h.reasons.join('、'))}${h.previous?'<small>原位置已修订，先核对现有边界和原话。</small>':''}</div>
   ${link('labels/'+item.annotation+'/'+h.version+'~'+h.index,(h.previous?'原预标':'复听')+' v'+h.version,'ear','text')}</div>`).join('')
}
export function rangeView(item){
 const c=item.coverage
 return `<section class="rangeBox"><div class="spread"><b>${esc(name(item))} · ${time(item.fromMs)} – ${time(item.toMs)}</b>
  ${link('labels/'+item.annotation+'/'+item.version+'~'+item.position,'已确认位置','wave','text')}</div>
  <p class="small">其他待处理片段　题内 ${c.inside}　跨边界 ${c.partial}　题外 ${c.outside}</p>${flags(item)}</section>`
}
export function ranges(r){
 dialog('实际回放范围 · '+r.title,
  '<p class="small">按用例选区对照原录音时间。题外提示保留备查，时序确认不代表原话已核准。</p>'+
  r.ranges.map(rangeView).join(''),'wide')
}
export async function compareMoments(records){
 const rev=app.revision
 const valid=records.filter(r=>r.timed>0&&r.usable)
 if(!valid.length||records.length>200)return
 const data=await api('labels/moments/compare',valid.map(({id,version})=>({id,version})))
 if(rev!==app.revision)return
 const map=new Map(valid.map(v=>[v.id,v.title]))
 const capable=data.filter(r=>!r.notice)
 const n=k=>capable.filter(r=>r[k]!=null&&r[k]<=2).length
 const rank=v=>v?'第 '+v+' 项':'没有接近位置'
 dialog('两种复核顺序的定位效果',
  `<p>从原始预标重新推荐听点，再和已确认事件对照。按 120 毫秒容差统计前两项的位置覆盖，未要求动作一致。没有调用模型。</p>
  <div class="labelCompare"><div>互动优先<b>${n('interaction')} / ${capable.length}</b></div><div>首问优先<b>${n('first')} / ${capable.length}</b></div><div>未参与对照<b>${records.length-valid.length+data.length-capable.length} 份</b></div></div>
  <p class="small">仅用于选择复核顺序，已确认事件可能来自 AI 辅助。不会修改标注或原用例。</p>`+
  rows(['录音','已确认动作','互动优先','首问优先','回查'],data.map(v=>`<tr><td>${esc(map.get(v.id))}</td>${v.notice?'<td colspan="4">'+esc(v.notice)+'</td>':
   `<td>${esc(focusNames[v.action]||v.action)}</td><td>${rank(v.interaction)}</td><td>${rank(v.first)}</td><td>${link('labels/'+v.id+'/'+v.version+'~'+v.position,'复听','ear','text')}</td>`}</tr>`).join(''),'labTable'),'wide')
}
