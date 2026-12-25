import {app,main,api,busy,esc,empty,fail,link,options,player,requestId,title} from '../ui.js'
import {labelMaterials} from './from-material.js'

const scenes={complete:'完整句',incomplete:'未完句',pause:'停顿后续说',wait:'要求停下',shift:'切换话题',backchannel:'简短附和'}
const seconds=ms=>(ms/1000).toFixed(2)+' 秒'
const countText=n=>n<60000?seconds(n):Math.floor(n/60000)+' 分 '+Math.floor(n/1000%60)+' 秒'
const sources=s=>s==='easyturn'?'Easy-Turn':'HumDial'

export async function originals(rev){
 const heading=title('选现有原声','从已导入的中文真人录音开始。先试听，再选择处理方式。',link('labels','返回标注库','back')+link('bench/cn5','全部公开基准','library'))
 const unavailable=()=>{main.innerHTML=heading+empty('没有待建档的原声','目前提供 Easy-Turn 和 HumDial 的六类真人原声。已建档的录音请从标注库继续。',link('labels','打开标注库'))}
 if(!app.originalRecordings)return unavailable()
 const prior=history.state?.voicePicker
 let seed=prior?.seed||requestId(),scene=prior?.scene,rows=[],counts={}
 const picked=new Set(prior?.picked||[])
 const live=()=>app.revision===rev
 const fetchRows=async key=>{
  const pool=await api('labels/materials/voices?seed='+encodeURIComponent(key))
  if(!live())return false
  rows=pool.choices;counts=pool.counts;seed=key
  if(!rows.length){unavailable();return false}
  for(const id of picked)if(!rows.some(r=>r.id===id))picked.delete(id)
  if(!counts[scene])scene=Object.keys(scenes).find(k=>counts[k])
  return true
 }
 if(!await fetchRows(seed))return
 main.innerHTML=heading+`<section id="voicePicker" class="panel pad">
 <div class="spread sourceTop"><div><h2>按场景选取</h2><p class="small" id="poolInfo"></p></div>
  <div class="buttons"><select id="perScene" aria-label="每类数量">${options({1:'每类 1 份',2:'每类 2 份',4:'每类 4 份',8:'每类 8 份',16:'每类 16 份'},String(prior?.count||2))}</select>
   <button id="evenPick">按数量勾选</button><button id="otherPicks" class="ghost">换一组</button></div></div>
 <div class="sourceBody"><div id="voiceScenes" role="group" aria-label="录音场景"></div>
  <div class="voiceSamples"><div class="spread sourceBar">
   <label class="inline"><input id="pickScene" type="checkbox"><b id="sceneName"></b></label>
   <span class="small" id="sceneHint"></span></div>
   <div id="voiceList"></div>
   <div id="voicePlayer" aria-live="polite"></div>
  </div></div>
 <div class="spread voiceChoose"><div><b id="voiceCount" role="status"></b>
  <p class="small">${app.localRecognition?'本机预标完成后，可核对原集文字或逐段复核时序。':'未连接本机引擎，可先建档、基础分段或手工标注。'}仅供评测。</p></div>
  <div class="buttons"><button id="clearVoices" class="text">清空勾选</button><button id="confirmVoices" class="primary">核对并建档</button></div></div>
 </section>`
 const root=document.getElementById('voicePicker'),q=s=>root.querySelector(s)
 const byGroup=k=>rows.filter(r=>r.family===k)
 const groups=Object.keys(scenes)
 const per=q('#perScene'),all=q('#pickScene'),list=q('#voiceList'),tabs=q('#voiceScenes')
 const confirm=q('#confirmVoices'),reroll=q('#otherPicks')
 const remember=()=>history.replaceState({...history.state,voicePicker:{seed,scene,count:+per.value,picked:[...picked]}},'')
 const ordered=()=>groups.flatMap(k=>byGroup(k))
 function update(){
  const group=byGroup(scene),on=group.filter(r=>picked.has(r.id))
  all.checked=on.length===group.length;all.indeterminate=!!on.length&&!all.checked
  for(const box of list.querySelectorAll('[data-sample]'))box.checked=picked.has(box.dataset.sample)
  for(const b of tabs.querySelectorAll('button')){
   const n=byGroup(b.value).filter(r=>picked.has(r.id)).length
   b.setAttribute('aria-pressed',String(b.value===scene))
   b.querySelector('small').textContent=n?'已选 '+n+' / '+(counts[b.value]||0):'可选 '+(counts[b.value]||0)
  }
  const chosen=rows.filter(r=>picked.has(r.id))
  q('#voiceCount').textContent=picked.size?`已选 ${picked.size} 份 · ${new Set(chosen.map(r=>r.family)).size} 类 · 约 ${countText(chosen.reduce((a,r)=>a+r.duration,0))}`:'尚未勾选录音'
  confirm.disabled=q('#clearVoices').disabled=!picked.size
  reroll.disabled=picked.size>0||!groups.some(k=>counts[k]>byGroup(k).length)
  reroll.title=picked.size?'请先清空勾选，避免丢失已选录音':'重新抽取未建档的录音'
  const n=groups.reduce((s,k)=>s+Math.min(+per.value,byGroup(k).length),0)
  q('#evenPick').textContent=`按数量勾选 ${n} 份`
  q('#evenPick').disabled=!!picked.size
  per.disabled=!!picked.size
  remember()
 }
 function listen(row,play){
  q('#voicePlayer').querySelector('audio')?.pause()
  q('#voicePlayer').innerHTML=`<span>${esc(row.number)} · ${seconds(row.duration)}</span>${player(row.track,'试听 '+row.number)}`
  const audio=q('#voicePlayer audio')
  audio.preload='metadata';audio.load()
  for(const btn of list.querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn.value===row.id))
  if(play)audio.play().catch(e=>{if(audio.isConnected&&e.name!=='AbortError')fail(e)})
 }
 function show(){
  const group=byGroup(scene)
  q('#sceneName').textContent=`勾选本组 ${group.length} 份`
  q('#sceneHint').textContent=`${sources(group[0].suite)} · ${scenes[scene]} · 展示 ${group.length} / ${counts[scene]}`
  list.innerHTML=group.map(r=>`<div>
   <label class="inline"><input type="checkbox" data-sample="${esc(r.id)}">${esc(r.number)}</label>
   <span>${seconds(r.duration)}</span><button type="button" class="text" value="${esc(r.id)}" aria-label="试听 ${esc(r.number)}">试听</button></div>`).join('')
  list.scrollTop=0;listen(group[0],false);update()
 }
 function populate(){
  const n=Object.values(counts).reduce((a,b)=>a+b,0)
  q('#poolInfo').textContent=`有 ${n} 份原声未建档。每类抽取至多 16 份，换组前请清空勾选。`
  tabs.innerHTML=groups.map(k=>`<button type="button" value="${k}" ${counts[k]?'':'disabled'}><span>${scenes[k]}</span><small></small></button>`).join('')
  show()
 }
 tabs.onclick=e=>{
  const b=e.target.closest('button')
  if(!b||!counts[b.value]||b.value===scene)return
  scene=b.value;show()
 }
 list.onchange=e=>{
  const id=e.target.dataset.sample
  if(e.target.checked)picked.add(id);else picked.delete(id)
  update()
 }
 list.onclick=e=>{
  const b=e.target.closest('button')
  if(b)listen(rows.find(r=>r.id===b.value),true)
 }
 all.onchange=()=>{for(const r of byGroup(scene))if(all.checked)picked.add(r.id);else picked.delete(r.id);update()}
 per.onchange=update
 q('#evenPick').onclick=()=>{
  for(const k of groups)for(const r of byGroup(k).slice(0,+per.value))picked.add(r.id)
  update()
 }
 q('#clearVoices').onclick=()=>{picked.clear();update()}
 reroll.onclick=()=>busy(reroll,async()=>{
  root.inert=true
  try{if(await fetchRows(requestId()))populate()}
  finally{root.inert=false}
 })
 confirm.onclick=()=>busy(confirm,async()=>{
  q('#voicePlayer audio')?.pause()
  const chosen=new Set(ordered().filter(r=>picked.has(r.id)).map(r=>r.id))
  root.inert=true
  try{await labelMaterials(chosen,()=>{picked.clear();remember()},true)}
  finally{root.inert=false}
 })
 populate()
}
