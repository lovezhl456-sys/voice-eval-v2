import {app,$,main,modal,actions,esc,title,link,button,empty,chip,rows,state,active,options,dialog,toast,go,reset,api,busy,player,millis,routes,outcomes,icon} from './ui.js'
import {saveRecipe} from './tasks/recipes.js'
import {controls} from './tasks/controls.js'
import {bindDraft} from './shared/drafts.js'
import {setDialog} from './library.js'
import {ruleNote,labelScopes} from './shared/label-rules.js'
import {readRecognition,recognitionLine,recognitionPair,recognitionTotals,recognitionFilters,byRecognition} from './analysis/recognition.js'
import {evidence} from './analysis/gateway.js'
import {bargeReview,reviewEnd} from './analysis/continuation.js'
import {recheckForReport} from './regression/recheck.js'
import {holdoutNote} from './shared/holdout.js'

let report,filter='all',focus=0,recognition=new Map(),textOnly=false
const changes={REGRESSED:'退步',FIXED:'修复',STABLE:'保持',BOTH:'仍需改进',UNKNOWN:'证据不足',NONE:'—'}
const labels={OK:'听感通过',ISSUE:'有问题',UNSURE:'待确认'}
const outcome=t=>!t?'—':t.result?chip(outcomes[t.result.verdict]||'待复核',['PASS','TIMELY'].includes(t.result.verdict)?'green':t.result.verdict==='ERROR'?'red':'amber'):state(t.status)
const change=x=>chip(changes[x],x==='REGRESSED'?'red':x==='FIXED'?'green':'')
const regression=r=>r.change==='REGRESSED'
const pending=r=>regression(r)&&!r.b?.review
const side=r=>r.b||r.a
const fmt=t=>t&&recognition.has(t.id)?recognitionLine(recognition.get(t.id)):t?.result?millis(t.result.firstMs):'—'
const unique=list=>[...new Set(list.map(r=>r.sample))]
const shortName=t=>esc(report.names[t?.target]||'')
function metrics(name,m,job,slot){
 return '<article class="panel pad"><div class="spread"><h2>'+chip(slot,'green')+' '+esc(name)+'</h2><small>'+m.count+' 通有记录</small></div>'+
 '<div class="stats"><div>文字命中<strong>'+m.matched+' <small>/ '+m.judged+'</small></strong></div><div>首声 P95<strong>'+millis(m.p95)+'</strong></div><div>抢答<strong>'+m.early+'</strong></div><div>执行失败<strong>'+m.failed+'</strong></div></div>'+
 '<p class="small">有结果 '+m.count+' 通，其中 '+(m.count-m.judged)+' 通无文字结论。首声按'+(job.paired?'双方共同':'本版')+'有效的 '+job.timed+' 个话轮计算。</p></article>'
}
function showProgress(r){
 const demo=r.scope==='DEMO'
 const done=r.finished
 return '<section class="panel pad"><div class="spread"><h2>'+state(r.status)+' '+done+' / '+r.total+' 通</h2>'+
 '<div class="buttons">'+controls(r)+'</div>'+'</div><progress max="'+r.total+'" value="'+done+'"></progress><p>'+
 (['PAUSED','PAUSING'].includes(r.status)||r.status==='RUNNING'&&r.notice?esc(r.notice):r.mode==='INBOUND'&&r.status==='RUNNING'?'正在等待或处理来电。请在任务开始的 60 秒内拨入分机 '+app.phone.extension+'。':
 r.status==='QUEUED'?'任务已经保存在队列中，轮到时自动开始。':'后台正在执行，你可以离开页面，稍后从评测任务返回。')+'</p></section>'
}
export async function loadReport(id,initial,rev,refresh=false){
 const choice=new URLSearchParams(location.hash.split('?')[1]).get('vs')||'B'
 const r=await api('jobs/'+encodeURIComponent(id)+'?candidate='+encodeURIComponent(choice))
 if(app.revision!==rev)return
 const updating=report?.id===id && refresh
 app.reportState={id:r.id,status:r.status,done:r.finished}
 report=r;filter=updating?filter:(initial||'all').split('?')[0]
 const demo=r.scope==='DEMO',live=r.scope==='LIVE',two=r.paired,running=active(r.status)||r.status==='PAUSED'
 const reg=r.rows.filter(regression),fixed=r.rows.filter(x=>x.change==='FIXED')
 const canReuse=['COMPLETED','PARTIAL'].includes(r.status)
 const first=r.rows[0]
 const scope=labelScopes(r.plan.samples)
 const labeled=app.admin&&scope.any
 const ids=labeled&&scope.recognition.size&&!running?r.rows.filter(x=>scope.recognition.has(x.sample)).flatMap(x=>[x.a?.id,x.b?.id]):[]
 const [identified,recheck]=await Promise.all([readRecognition(ids,rev),recheckForReport(r)])
 if(app.revision!==rev)return
 recognition=identified;textOnly=scope.onlyText&&identified.size>0
 if(!recognition.size&&Object.hasOwn(recognitionFilters,filter))filter='all'
 let actionsHtml=demo?button('own','换成我的录音','upload','primary'):live?link('phone','电话接入','phone'):button('repeat','再次评测','repeat')
 if(!demo&&!live&&canReuse)actionsHtml+=button('compare','用此结果做基线','add','primary')
 if(labeled&&scope.timing&&!running)actionsHtml+=link('labels/timing/'+id+'~'+r.candidate,'时序复核','wave')+link('labels/answers/'+id+'~'+r.candidate,'回答复核','ear')
 if(app.admin&&r.scope==='FIXED'&&!r.plan.basis&&!r.plan.selection&&!running)actionsHtml+=button('saveFromReport','保存为方案','sets')
 if(app.regressionEnabled&&app.admin&&r.scope==='FIXED'&&canReuse&&!running)actionsHtml+=link('regression/new/job~'+id+'~'+(r.plan.basis?'B':'A'),'创建回归计划','repeat','text')
 const tips=demo?'<div class="hint demo">'+chip('离线示例','blue')+' 合成提示音与时序仅用于演示，不代表真实模型成绩。'+(r.plan.basis?'本次只复测上一版的退步项。':'候选版有意模拟一次超时、一次答错和两次迟答。')+'</div>':''
 const variants=r.plan.targets.length>2?'<div class="tabs">'+r.plan.targets.slice(1).map((id,i)=>{
  const letter=String.fromCharCode(66+i)
  return link('report/'+r.id+'/all?vs='+letter,'A 对 '+letter+' · '+r.names[id],null,letter===r.candidate?'selected':'ghost')
 }).join('')+'</div>':''
 const stable=two&&canReuse?'<section class="panel resultBar"><div><b>'+r.rows.length+' 组同题</b><span class="redText">'+reg.length+' 项退步</span><span class="greenText">'+fixed.length+' 项修复</span></div><div class="buttons">'+
 (reg.length?button('regSet','将退步项存为回归集','sets')+(demo?button('demo:'+r.id,'验证修复','repeat','primary'):button('retryReg','只复测退步项','repeat','primary')):'')+'</div></section>':''
 main.innerHTML=title(r.title,routes[r.mode]+' · 计划 '+r.total+' 通 · '+(live?'自然来电单独归档':two?'按录音指纹、轮次配对':'基线已随任务保存'),running?link('jobs','全部任务','jobs'):actionsHtml)+(!running&&!live?'<div class="buttons gap">'+link('compare/'+r.id,'多路同题与验收','jobs')+(app.trends&&!demo?link('trends/job/'+id+'~'+(two?r.candidate:'A'),'版本趋势','jobs'):'')+link('calls/batch/'+r.id,'查看本批通话','ear')+'</div>':'')+tips+variants+
 (running?showProgress(r):'<div class="buttons gap">'+(demo&&r.status==='PARTIAL'?chip('示例已完成','green'):state(r.status))+'<span class="small">'+esc(demo&&r.status==='PARTIAL'?'已保留模拟超时记录':r.notice)+'</span>'+(r.plan.basis?link('report/'+r.plan.basis,'查看原报告','back','text'):'')+
 (!demo&&!live&&r.missing?.length?button('retryMissing','复测未完成项','repeat'):'')+'</div>')+
 recheck+holdoutNote(r.cohort)+(labeled?ruleNote(r.plan.rules,r.plan.samples,!running):'')+
 recognitionTotals(r,recognition)+
 (!textOnly&&!running&&!live&&first?'<div class="'+(two?'grid':'')+'">'+metrics(r.names[first.a?.target]||'基线',r.a,r,'A')+(two?metrics(r.names[first.b?.target]||'候选',r.b,r,r.candidate):'')+'</div>':'')+stable+
 '<section class="panel"><div class="panelHead"><h2>逐通复听</h2><div id="filters" class="tabs"></div></div><div id="details"></div></section>'+
 '<details class="panel pad"><summary>指标口径与评测设置</summary>'+(recognition.size?'<p>识别题按确认的原片段回放。参考与终稿统一字宽和大小写后仅保留字母和数字，逐字比较。增、删、替换各算一次，整段相同才算命中。不会按助手回答补全终稿。</p>':'')+(textOnly?'':'<p>首声为客户首轮最后一个有效帧结束至助手首个有效帧的时间，负值标为抢答，超过 3 秒标为过慢。插话停声按旧回答音轨计算，超过 800 ms 标记为慢。未形成重叠单独列出。</p><p>内容按末轮文字是否包含预期短语判定，不能代替对合成语音的复听。没有判分文本时仅显示时序。失败、未知和人工意见各自保留。P95 采用线性插值。'+(demo?'示例时间为合成值。':'')+'</p>')+'<p>本批最高预留 $'+r.plan.estimate+' · '+r.plan.repeats+' 遍</p></details>'
 draw()
}
function view(){
 const all=report.rows.map((r,i)=>({...r,i}))
 if(Object.hasOwn(recognitionFilters,filter))return all.filter(r=>byRecognition(r,filter,recognition))
 if(filter==='pending')return all.filter(pending)
 if(filter==='failed')return all.filter(r=>r.a?.status==='FAILED'||r.b?.status==='FAILED')
 return filter==='all'?all:all.filter(r=>r.change===filter)
}
function draw(){
 const r=report
 const filters=r.paired?{all:'全部',REGRESSED:'退步',pending:'待复听',FIXED:'修复',failed:'执行失败'}:{all:'全部',failed:'执行失败'}
 $('#filters').innerHTML=Object.entries(filters).map(([v,n])=>button('filter:'+v,n,null,filter===v?'selected':'ghost')).join('')
 for(const b of main.querySelectorAll('#asrStats [data-act]')){
  const on=b.dataset.act==='filter:'+filter
  b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on))
 }
 const list=view()
 $('#details').innerHTML=list.length?rows(['题目',...(r.paired?['版本 A','版本 '+r.candidate,'变化']:['结果',textOnly?'编辑距离 / 参考字数':recognition.size?'首声 / 识别差异':'首声等待']),'复听意见',''],list.map(x=>{
  const t=side(x)
  const result=r.paired?'<td>'+outcome(x.a)+'<small>'+fmt(x.a)+'</small></td><td>'+outcome(x.b)+'<small>'+fmt(x.b)+'</small></td><td>'+change(x.change)+'</td>':
   '<td>'+outcome(x.a)+'</td><td>'+fmt(x.a)+'</td>'
  return '<tr data-row="'+x.i+'"><td class="name">'+(x.originalNo?chip('#'+x.originalNo):'')+esc(x.title)+(r.plan.repeats>1?'<small>第 '+x.round+' 遍</small>':'')+'</td>'+result+
  '<td>'+esc(labels[t?.review?.verdict]||'—')+'</td><td>'+(t?.result||x.a?.result?button('listen:'+x.i,'复听','ear','text'):state(t?.status))+'</td></tr>'
 }).join(''),'listScroll'):empty('没有符合条件的记录','换一个筛选条件试试。',button('filter:all','查看全部'))
}
function checkInterruption(r){
 if(!r)return ''
 return '<div class="hint bargeReview"><b>抢答位置早于旧回答停播，请对听</b>'+
  '<p>原判检出声音后，旧回答在 '+millis(r.stop)+' 收到停播指令。用户说到 '+millis(r.end)+
  '，随后才出现下一段播放记录。请核对前一个声音是否属于旧回答尾音。原判保留。</p>'+
  '<div class="buttons">'+button('seek:'+r.focus,'听原判位置 '+millis(r.focus),'ear','ghost')+
  button('seek:'+r.next,'听下一段播放 '+millis(r.next),'ear','ghost')+'</div></div>'
}
function column(t,k,mode){
 if(!t)return ''
 if(!t.result)return '<div>'+state(t.status)+'</div>'
 const o=t.result,c=recognition.get(t.id),edge=reviewEnd(o)
 const local=o.events.find(e=>e.type==='local.recognition')
 return '<div class="column"><h3>'+chip(k)+' '+shortName(t)+'</h3><div class="buttons">'+outcome(t)+(c?'':'<b>首声 '+fmt(t)+'</b>')+(o.stopMs!=null?'<b>停声 '+millis(o.stopMs)+'</b>':'')+'</div>'+
 (o.error?'<p class="warn">'+esc(o.error)+'</p>':'')+
 (t.mixed?checkInterruption(bargeReview(mode,o)):'')+
 (t.mixed&&edge!=null?'<div class="hint reviewEnd">标注句末后客户轨仍有声音，请核对尾音、背景声或下一句。'+
   button('seek:'+edge,'听句末 '+millis(edge),'ear','ghost')+'</div>':'')+
 evidence(o)+
 (local?'<p class="small">'+esc(local.text)+' · 仅识别原声</p>':t.mixed?(c?'<details><summary>查看本次回放录音</summary>':'')+'<label>双方合听'+player(t.mixed,k+' 双方合听')+'</label><details><summary>分轨播放</summary><label>客户'+player(t.caller,k+' 客户')+'</label><label>助手'+player(t.assistant,k+' 助手')+'</label></details>'+(c?'</details>':''):'')+
 recognitionPair(c,o.heard)+(!c?.annotation&&o.heard?'<p>识别　'+esc(o.heard)+'</p>':'')+(o.answer?'<p>回答　'+esc(o.answer)+'</p>':'')+
 (o.turns?.length>1?'<p>逐轮首声　'+o.turns.map(v=>millis(v.waitMs)).join(' / ')+'</p>':'')+
 '<details><summary>事件时间轴 · '+o.events.length+' 条</summary><p class="small">调度最大偏差 '+millis(o.lagMs)+'</p><ol class="events">'+o.events.map(e=>'<li><button class="text seek" data-act="seek:'+e.ms+'">'+(e.ms/1000).toFixed(2)+' s</button><span>'+esc(e.text||e.type)+'</span></li>').join('')+'</ol></details></div>'
}
actions.listen=idx=>{
 focus=Number(idx)
 const x=report.rows[focus], t=side(x),visible=view()
 const pos=visible.findIndex(r=>r.i===focus)
 const asr=[x.a,x.b].some(v=>recognition.has(v?.id)||v?.result?.events.some(e=>e.type==='local.recognition'))
 const original=asr?app.samples.find(s=>s.id===x.sample)?.spec:null
 dialog(x.title,'<div class="spread">'+(x.b?change(x.change):'<span>单通复听</span>')+'<small>第 '+(pos+1)+' / '+visible.length+' 组 · 第 '+x.round+' 遍</small></div>'+
 (original?.clips?.length===1?`<label class="asrInput">原声选区 · ${(original.durationMs/1000).toFixed(2)} 秒${player(original.clips[0],'原声选区')}</label>`:'')+
 '<div class="'+(x.b?'grid':'solo')+'">'+column(x.a,'A',x.mode)+column(x.b,report.candidate,x.mode)+'</div>'+
 '<div class="buttons">'+[x.a,x.b].filter(t=>t?.mixed).map(t=>link('calls/'+t.id,'逐轮听评 · '+shortName(t),'ear','text')).join('')+'</div>'+
 '<p class="small">输入指纹 '+esc(x.fingerprint.slice(0,16))+'…</p>'+
 (t?.result?'<form id="review"><h3>记录'+(x.b?'版本 '+report.candidate+' 的':'')+'复听意见</h3><div class="buttons"><select aria-label="复听意见" name="verdict">'+options(labels,t.review?.verdict||'UNSURE')+'</select><input class="grow" name="note" aria-label="听评备注" maxlength="600" placeholder="例如 客户改口后仍在播旧回复" value="'+esc(t.review?.note||'')+'"><button class="primary">保存意见</button></div></form>':'')+
 '<div class="buttons end">'+(pos>0?button('listen:'+visible[pos-1].i,'上一题','back'):'')+(pos+1<visible.length?button('listen:'+visible[pos+1].i,'下一题','arrow'):'')+'</div>','listen')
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
 if(a){a.currentTime=Math.max(0,ms/1000-.6);return a.play()}
}
actions.filter=k=>{
 filter=k;history.replaceState(null,'','#report/'+report.id+'/'+k+'?vs='+report.candidate);draw()
 $('#filters .selected,#asrStats .selected')?.focus({preventScroll:true})
 if(Object.hasOwn(recognitionFilters,k))$('#asrStats')?.scrollIntoView({block:'start'})
}
actions.regSet=()=>setDialog(unique(report.rows.filter(regression)),report.id,report.title.slice(0,80)+' · 退步项')
function rerun(items,basis,keep){
 const p=report.plan
 const samples=unique(items)
 const partial=items.length<samples.length*p.repeats
 const slot=report.paired?report.candidate:'A'
 const target=items[0]&&side(items[0])?.target
 const follow=basis||partial
 if(partial&&!['COMPLETED','PARTIAL'].includes(report.status))throw new Error('请先从原报告复测未完成项')
 reset({title:p.title.slice(0,124)+' · 复测',samples,mode:p.mode,repeats:p.repeats,
   targets:keep?(partial?[target]:p.targets):[],basis:follow?report.id:'',basisSlot:follow?slot:'',
   ...(partial?{selection:{job:report.id,runs:items.map(x=>side(x).id)}}:{})})
 go('new')
}
actions.saveFromReport=()=>{
 const {title,mode,samples,targets,repeats}=report.plan
 saveRecipe({title,mode,samples,targets,repeats})
}
actions.repeat=()=>rerun(report.rows,false,true)
actions.compare=()=>rerun(report.rows,true,false)
actions.retryReg=()=>{
 const items=report.rows.filter(regression)
 const p=report.plan
 reset({title:p.title.slice(0,124)+' · 退步复测',samples:unique(items),mode:p.mode,repeats:p.repeats,
   selection:{job:report.id,runs:items.map(x=>x.b.id)},basis:report.id,basisSlot:report.candidate})
 go('new')
}
actions.retryMissing=()=>{
 const {plan:p,missing}=report
 dialog('选择需要补跑的通话','<form id="chooseRuns"><p>已完成的结果直接引用。未勾选的失败和取消项仍保留原状态。</p><div class="scrollRows">'+missing.map(t=>
  '<label class="inline"><input type="checkbox" name="runs" checked value="'+esc(t.id)+'">'+esc(t.title)+' · '+esc(t.slot)+' · 第 '+t.roundNo+' 遍 · '+(t.status==='FAILED'?'失败':'取消')+'</label>').join('')+'</div><button class="primary">核对补跑计划</button></form>')
 $('#chooseRuns').onsubmit=e=>{
   e.preventDefault()
   const runs=new FormData(e.currentTarget).getAll('runs')
   if(!runs.length){toast('请至少选择一通');return}
   reset({title:p.title.slice(0,124)+' · 补跑',samples:p.samples,targets:p.targets,repeats:p.repeats,mode:p.mode,
    basis:p.basis,basisSlot:p.basisSlot,selection:{job:report.id,runs}})
   modal.close();go('new')
 }
}
