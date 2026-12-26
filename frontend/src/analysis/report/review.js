import {app,$,modal,actions,esc,link,button,chip,state,options,dialog,toast,api,busy,player,millis} from '../../ui.js'
import {bindDraft} from '../../shared/drafts.js'
import {listenTools,bindTools} from '../insights/listen.js'
import {recognitionPair} from '../recognition.js'
import {bargeReview,reviewEnd} from '../continuation.js'
import {evidence} from '../gateway.js'
import {labels,outcome,change,side,fmt} from './format.js'

function checkInterruption(r){
 if(!r)return ''
 return '<div class="hint bargeReview"><b>抢答位置早于旧回答停播，请对听</b>'+
  '<p>原判检出声音后，旧回答在 '+millis(r.stop)+' 收到停播指令。用户说到 '+millis(r.end)+
  '，随后才出现下一段播放记录。请核对前一个声音是否属于旧回答尾音。原判保留。</p>'+
  '<div class="buttons">'+button('seek:'+r.focus,'听原判位置 '+millis(r.focus),'ear','ghost')+
  button('seek:'+r.next,'听下一段播放 '+millis(r.next),'ear','ghost')+'</div></div>'
}
function column(t,k,recognition,shortName,mode){
 if(!t)return ''
 if(!t.result)return '<div>'+state(t.status)+'</div>'
 const o=t.result,c=recognition.get(t.id),edge=reviewEnd(o)
 const events=o.events||[]
 const local=events.find(e=>e.type==='local.recognition')
 return '<div class="column"><h3>'+chip(k)+' '+shortName(t)+'</h3><div class="buttons">'+outcome(t)+(c?'':'<b>首声 '+fmt(t,recognition)+'</b>')+(o.stopMs!=null?'<b>停声 '+millis(o.stopMs)+'</b>':'')+'</div>'+
 (o.error?'<p class="warn">'+esc(o.error)+'</p>':'')+
 (t.mixed?checkInterruption(bargeReview(mode,o)):'')+
 (t.mixed&&edge!=null?'<div class="hint reviewEnd">标注句末后客户轨仍有声音，请核对尾音、背景声或下一句。'+
   button('seek:'+edge,'听句末 '+millis(edge),'ear','ghost')+'</div>':'')+
 evidence(o)+
 (local?'<p class="small">'+esc(local.text)+' · 仅识别原声</p>':t.mixed?(c?'<details><summary>查看本次回放录音</summary>':'')+'<label>双方合听'+player(t.mixed,k+' 双方合听')+'</label><details><summary>分轨播放</summary><label>客户'+player(t.caller,k+' 客户')+'</label><label>助手'+player(t.assistant,k+' 助手')+'</label></details>'+(c?'</details>':''):'')+
 recognitionPair(c,o.heard)+(!c?.annotation&&o.heard?'<p>识别　'+esc(o.heard)+'</p>':'')+(o.answer?'<p>回答　'+esc(o.answer)+'</p>':'')+
 (o.turns?.length>1?'<p>逐轮首声　'+o.turns.map(v=>millis(v.waitMs)).join(' / ')+'</p>':'')+
 '<details><summary>事件时间轴 · '+events.length+' 条</summary><p class="small">调度最大偏差 '+millis(o.lagMs)+'</p><ol class="events">'+events.map(e=>'<li><button class="text seek" data-act="seek:'+e.ms+'">'+(e.ms/1000).toFixed(2)+' s</button><span>'+esc(e.text||e.type)+'</span></li>').join('')+'</ol></details></div>'
}
export function openReview(focus,{report,recognition,visible,study,source,draw}){
 const shortName=t=>esc(report.names[t?.target]||'')
 const x=report.rows[focus],t=side(x)
 const pos=visible.findIndex(r=>r.i===focus)
 const asr=[x.a,x.b].some(v=>recognition.has(v?.id)||v?.result?.events?.some(e=>e.type==='local.recognition'))
 const original=asr?app.samples.find(s=>s.id===x.sample)?.spec:null
 dialog(study?.topic?study.number+' · '+study.topic:x.title,'<div class="spread">'+(x.b?change(x.change):'<span>单通复听</span>')+'<small>第 '+(pos+1)+' / '+visible.length+' 组 · 第 '+x.round+' 遍</small></div>'+
 listenTools(report,x,study,source)+
 (original?.clips?.length===1?`<label class="asrInput">原声选区 · ${(original.durationMs/1000).toFixed(2)} 秒${player(original.clips[0],'原声选区')}</label>`:'')+
 '<div class="'+(x.b?'grid':'solo')+'">'+column(x.a,'A',recognition,shortName,x.mode)+column(x.b,report.candidate,recognition,shortName,x.mode)+'</div>'+
 '<div class="buttons">'+[x.a,x.b].filter(t=>t?.mixed).map(t=>link('trace/'+t.id,t.slot+' 版时间轴','wave','text')+link('calls/'+t.id,'逐轮听评 · '+shortName(t),'ear','text')).join('')+'</div>'+
 '<p class="small">输入指纹 '+esc(x.fingerprint.slice(0,16))+'…</p>'+
 (t?.result?'<form id="review"><h3>记录'+(x.b?'版本 '+report.candidate+' 的':'')+'复听意见</h3><div class="buttons"><select aria-label="复听意见" name="verdict">'+options(labels,t.review?.verdict||'UNSURE')+'</select><input class="grow" name="note" aria-label="听评备注" maxlength="600" placeholder="例如 客户改口后仍在播旧回复" value="'+esc(t.review?.note||'')+'"><button class="primary">保存意见</button></div></form>':'')+
 '<div class="buttons end">'+(pos>0?button('listen:'+visible[pos-1].i,'上一题','back'):'')+(pos+1<visible.length?button('listen:'+visible[pos+1].i,'下一题','arrow'):'')+'</div>','listen')
 bindTools(modal)
 const review=$('#review')
 const clip=modal.querySelector('.asrInput audio')
 if(clip){clip.preload='metadata';clip.load()}
 if(asr&&review)review.elements.note.placeholder='例如 数字读音正确，记录方式不同'
 const draft=review?bindDraft(review,['quick',t.id],['verdict','note'],{version:JSON.stringify(t.review||null)}):null
 if(review)review.onsubmit=e=>{
  e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget))
  busy(e.submitter,async()=>{
   await api('runs/'+t.id+'/review',data);t.review=data
   draft.clear()
   if(!review.isConnected)return
   const y=$('.listScroll')?.scrollTop||0
   modal.close();draw();if($('.listScroll'))$('.listScroll').scrollTop=y
   const row=$('[data-row="'+focus+'"] button')||$('#filters button')
   row?.focus({preventScroll:true});toast('复听意见已保存')
  })
 }
}
actions.seek=(ms,el)=>{
 const a=el.closest('.column').querySelector('audio')||modal.querySelector('.asrInput audio')
 if(a?.parentElement.closest('details'))a.parentElement.closest('details').open=true
 if(a){a.currentTime=Math.max(0,ms/1000-.3);return a.play()}
}
