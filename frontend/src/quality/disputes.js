import {app,main,$,title,esc,api,empty,rows,chip,link,button,busy,modal,dialog,toast,go} from '../ui.js'
import {rechecks} from './recheck.js'
import {root} from './forms.js'
import {subjects,outcome,formFields,bindChoice} from './choice.js'

const states={OPEN:'独立复核中',CONFLICT:'需裁决',AGREED:'双人一致',DECIDED:'已裁决',RECHECK:'需人工复查'}
const names={A:'甲',B:'乙',JUDGE:'裁决人'},stages={FIRST:'初判',FINAL:'最终判断',DECISION:'裁决'}
function explain(v){
 return [outcome[v.value],v.startMs!=null?v.startMs+'–'+v.endMs+' ms':'',v.text,v.note].filter(Boolean).map(esc).join(' · ')
}
function entry(code){
 const url=new URL('label-review.html',location.href);url.hash=code
 return url.href
}
async function invitations(id,rev){
 const codes=await api(root+'rounds/'+id+'/links',{})
 if(app.revision!==rev)return
 dialog('分配独立入口',`<p>让两位复核人在这台设备上分别使用自己的入口。不要把两个入口交给同一人，也不要公开链接。</p>
  ${['a','b'].map((s,i)=>`<div class="qCallout spread"><b>${i?'乙席':'甲席'}</b><div class="buttons">
    <a class="btn primary" href="${esc(entry(codes[s]))}" target="_blank" rel="noopener noreferrer">打开${i?'乙':'甲'}席</a>
    <button data-copy="${s}">复制入口</button></div></div>`).join('')}
  <p class="small">仍需工作台管理权限。首次进入会绑定复核代号。不同代号不能证明是不同自然人，请自行安排独立复核。</p>
  <div id="qCopied" role="status"></div>`)
 for(const b of modal.querySelectorAll('[data-copy]'))b.onclick=()=>busy(b,async()=>{
  const url=entry(codes[b.dataset.copy])
  try{await navigator.clipboard.writeText(url);$('#qCopied').textContent='已复制该席位入口'}
  catch{$('#qCopied').innerHTML=`<input readonly aria-label="席位链接" value="${esc(url)}">`;$('#qCopied input').select()}
 })
}
async function inspect(row,info,rev){
 const clip=await api(root+'replay/'+row.id,{})
 if(rev!==app.revision)return
 const urls=[]
 const audio=(body,label)=>{
  const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(body),c=>c.charCodeAt(0))],{type:'audio/wav'}))
  urls.push(url)
  return `<label>${label}<audio controls preload="metadata" src="${url}"></audio></label>`
 }
 const w=row.task,judge=row.state==='CONFLICT'
 const reference=info.subject==='BOUNDARY'?w.start+'–'+w.end+' ms':info.subject==='TEXT'?w.reference:outcome[w.reference]
 const stale=w.version!==row.latest
 const canUse=!stale&&info.kind==='MANUAL'&&['DECIDED','AGREED'].includes(row.state)&&info.subject!=='TAG'
   &&(info.subject!=='GAP'||row.decision.value==='SPEECH')
 dialog(judge?'复听与裁决':'核对复核记录',`<div class="qCallout"><b>${subjects[info.subject]} · 样本 ${row.seq}</b>
  <p>原声 ${w.from}–${w.to} ms · 版本 ${w.version} ${info.subject==='TURN'?'· 判断点在本段 '+(w.stop-w.from)+' ms':''}</p>
  ${reference?'<p>原参考或建议　'+esc(reference)+'</p>':''}</div>
  <div class="qClip">${audio(clip.audio,'客户')+ (clip.peer?audio(clip.peer,'同一时段 · 对侧'):'')}</div>
  <h3>两席意见与修订</h3>
  ${row.votes.map(v=>`<div class="qVote"><b>${names[v.seat]} · ${stages[v.stage]}</b>
    <span>${explain(v.choice)}</span><small>${esc(v.reviewer)}</small></div>`).join('')}
  <details id="disputeCheck"><summary>按需复判与历史记录</summary><div id="recheckBody"></div></details>
  ${stale?'<p class="qWarning">原标注已有新版本，本轮只保留证据，不能沿用旧意见。</p>':''}
  ${judge?`<form id="qJudge">
   <label>第三人代号<input name="reviewer" maxlength="60" required placeholder="不能与甲乙重复"></label>
   ${formFields(info.subject,clip.duration,true)}
   <div class="buttons end"><button class="primary">提交裁决</button></div></form>`:
   `<div class="buttons end">${link('labels/'+w.id+'/'+w.version+'~'+Math.max(0,w.index),'原标注版本','ear')}
    ${canUse?link('labels/'+w.id+'/apply~'+row.id,'带回标注核对','arrow','primary'):''}</div>`}`,'listen')
 modal.addEventListener('close',()=>{for(const u of urls)URL.revokeObjectURL(u)},{once:true})
 rechecks(row,info)
 if(!judge)return
 const form=$('#qJudge'),read=bindChoice(form,modal.querySelector('audio')),began=Date.now()
 form.onsubmit=e=>{
  e.preventDefault()
  if(form.inert)return
  const choice=read()
  busy(e.submitter,async()=>{
   form.inert=true
   try{
    await api(root+'judge/'+row.id,{reviewer:form.elements.reviewer.value,choice,elapsed:Math.max(0,Math.min(86400000,Date.now()-began))})
    if(!form.isConnected)return
    modal.close();toast('裁决已保存。人工标注保持原版本');go('labels/audit/'+info.id)
   }finally{form.inert=false}
  })
 }
}
export async function reviewDetail(id,rev,nav,kinds){
 const {round:r,items}=await api(root+'rounds/'+id)
 if(app.revision!==rev)return
 const count=state=>items.filter(i=>i.state===state).length
 const done=items.filter(i=>i.state!=='OPEN')
 const changed=done.filter(i=>i.matched!=null&&!i.matched).length
 const initially=done.filter(i=>i.votes.some(x=>x.seat==='JUDGE')||i.state==='CONFLICT').length
 const verdict=d=>d?chip('已提交','green'):chip('待提交')
 main.innerHTML=title(r.title,kinds[r.kind]+' · '+subjects[r.subject]+' · 从 '+r.pool+' 个候选抽取 '+items.length+' 份',
   link('labels/quality','全部任务','back')+button('reloadRound','刷新进度','repeat')+button('openSeats','分配盲审入口','ear','primary'))+
  nav+`<section class="panel"><div class="pad"><div class="spread"><h2>已收齐 ${done.length} / ${items.length} 份</h2>
   <div class="buttons">${chip('需裁决 '+count('CONFLICT'),count('CONFLICT')?'amber':'')}${chip('未决 '+count('RECHECK'))}</div></div>
   <div class="meter"><i style="width:${100*done.length/items.length}%"></i></div>
   <p class="small">原始分歧 ${initially} 份 · 与已有参考不符或需补录 ${changed} 份。收齐两席意见后才展示详情。${r.kind!=='MANUAL'?'本任务用于校准或抽检，不会发布评测答案。':''}</p></div>
   <div class="qToolbar"><label class="inline"><input id="qOnlyDisputes" type="checkbox">仅看需裁决</label>
   ${r.kind!=='MANUAL'?link('labels/policies','查看所属策略',null,'text'):''}</div><div id="qItems"></div></section>`
 const draw=()=>{
  const data=items.filter(row=>!$('#qOnlyDisputes').checked||row.state==='CONFLICT')
  $('#qItems').innerHTML=data.length?rows(['样本','甲席','乙席','进度','结论',''],data.map(row=>`<tr>
   <td>${row.seq}</td><td>${verdict(row.aDone)}</td><td>${verdict(row.bDone)}</td>
   <td>${chip(states[row.state],row.state==='CONFLICT'?'amber':row.state==='AGREED'?'green':'')}</td>
   <td>${row.decision?esc(outcome[row.decision.value]):'—'}</td>
   <td>${row.state==='OPEN'?'':button('inspectCheck:'+row.seq,row.state==='CONFLICT'?'复听并裁决':'查看意见','ear','text')}</td></tr>`).join(''),'labTable'):empty('目前没有需要裁决的样本','取消筛选查看全部进度。')
  for(const b of $('#qItems').querySelectorAll('button'))b.onclick=()=>busy(b,()=>inspect(items[+b.dataset.act.split(':')[1]-1],r,rev))
 }
 $('#qOnlyDisputes').onchange=draw;draw()
 $('[data-act="openSeats"]').onclick=e=>busy(e.currentTarget,()=>invitations(id,rev))
 $('[data-act="reloadRound"]').onclick=()=>go('labels/audit/'+id)
}
