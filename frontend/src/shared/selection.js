import {esc,dialog,modal,button,options,chip,modes} from '../ui.js'

const checks={
 REPLY:'句末接话',WAIT:'等待至续说结束',PAUSE:'只查停顿',WAIT_REPLY:'等待后接话',
 STOP:'打断停播',CONTINUE:'附和续播',ASR:'原话识别',OTHER:'其他标注'
}
const scope=s=>checks[s.labelScope]||(s.fromLabel?'标注用例':modes[s.mode]||'其他用例')
const countWord=(n,txt)=>n?txt+' '+n+' 题':''
export function mountSelection(host,samples){
 if(!host||!samples.length)return
 const seen=new Map()
 const data=samples.map((s,i)=>{
  const audio=s.spec?.clips||[]
  const key=audio.length?JSON.stringify(audio):'empty-'+i
  const group=seen.get(key)||[]
  group.push(i+1)
  seen.set(key,group)
  return {index:i+1,title:(s.originalNo?'#'+s.originalNo+' · ':'')+s.title,
   kind:scope(s),group,ms:s.spec?.durationMs,clip:audio.length===1?audio[0]:null}
 })
 const repeated=[...seen.values()].filter(x=>x.length>1).length
 const follow=samples.filter(s=>s.labelScope==='WAIT_REPLY').length
 const waits=samples.filter(s=>['WAIT','PAUSE'].includes(s.labelScope)).length
 const warning=[countWord(follow,'等待后接话'),countWord(waits,'只查等待'),repeated?'相同选区 '+repeated+' 组':''].filter(Boolean)
 host.innerHTML=`<div class="selectionFacts">${button('seeSelected','查看选题清单','library','text')}<span>${warning.join(' · ')}</span></div>`
 host.querySelector('button').onclick=()=>inspect(data,repeated)
}

function inspect(data,repeated){
 const groups={}
 for(const {kind} of data)groups[kind]=(groups[kind]||0)+1
 dialog('选题清单 · '+data.length+' 题',`<section id="selectedClips">
   <div class="selectionFilter">
    <input type="search" placeholder="按题名或原题号查找" aria-label="在选题中查找" autofocus>
    <select aria-label="按检查内容筛选">${options({'':'全部检查内容',...Object.fromEntries(Object.entries(groups).map(([s,n])=>[s,s+' · '+n]))},'')}</select>
    ${repeated?`<label class="inline"><input type="checkbox">相同选区 · ${repeated} 组</label>`:''}
   </div>
   <p class="small">同一音轨和相同裁剪范围可能对应多种判据。独立输入还取决于线路、回放方式和指令，以报告为准。</p>
   <div id="selectionRows" class="scrollRows" role="list"></div>
   <div class="selectionFoot"><span aria-live="polite"></span><audio controls hidden preload="none" aria-label="已选原声试听"></audio></div>
  </section>`,'listen')
 const box=modal.querySelector('#selectedClips'),find=box.querySelector('[type=search]'),scope=box.querySelector('select')
 const same=box.querySelector('[type=checkbox]'),list=box.querySelector('#selectionRows'),message=box.querySelector('.selectionFoot span')
 const audio=box.querySelector('audio')
 const stop=()=>{audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true}
 function draw(){
  if(!audio.hidden)stop()
  const q=find.value.trim().toLowerCase()
  const shown=data.filter(r=>(!scope.value||r.kind===scope.value)&&(!same?.checked||r.group.length>1)&&r.title.toLowerCase().includes(q))
  const seconds=shown.reduce((s,r)=>s+(r.ms||0),0)/1000
  list.innerHTML=shown.map(r=>`<div role="listitem">
    <span>${r.index}</span><div>${esc(r.title)}${r.group.length>1?`<small>相同选区　${r.group.slice(0,8).join('、')}${r.group.length>8?' 等 '+r.group.length+' 题':''}</small>`:''}</div>
    ${chip(r.kind)}<span>${Number.isInteger(r.ms)?(r.ms/1000).toFixed(2)+' 秒':'—'}</span>
    ${r.clip?button('hearSelection:'+r.index,'试听','play','text'):'<span class="small">多段录音</span>'}
   </div>`).join('')||'<p>没有匹配的题目。请调整筛选条件。</p>'
  message.textContent='显示 '+shown.length+' / '+data.length+' 题 · 原声 '+seconds.toFixed(1)+' 秒'
  list.scrollTop=0
 }
 list.onclick=e=>{
  const b=e.target.closest('[data-act^="hearSelection:"]')
  if(!b)return
  const row=data[Number(b.dataset.act.split(':')[1])-1]
  if(!row?.clip)return
  const src='./api/audio/'+encodeURIComponent(row.clip)
  if(audio.getAttribute('src')!==src){audio.src=src;audio.hidden=false}
  message.textContent='正在试听第 '+row.index+' 题'
  audio.play().catch(err=>{if(err.name!=='AbortError')message.textContent='暂时无法试听，请核对原声'})
 }
 audio.onended=()=>{message.textContent='试听结束'}
 find.oninput=draw;scope.onchange=draw
 if(same)same.onchange=draw
 modal.addEventListener('close',stop,{once:true})
 draw()
}
