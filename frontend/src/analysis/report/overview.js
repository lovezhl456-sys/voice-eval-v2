import {origin,sourceNote,comparisonParams,backTo} from '../inspection/provenance/navigation.js'
import {app,main,button,link,title,chip,esc,state,millis,routes} from '../../ui.js'
import {headline} from '../inspection/data.js'
import {holdoutNote} from '../../shared/holdout.js'
import {controls} from '../../tasks/controls.js'
import {ruleNote} from '../../shared/label-rules.js'
import {recognitionTotals} from '../recognition.js'
import {decisionPanel} from '../decision/index.js'
import {mountDistribution} from '../trace/distribution.js'
import {regression} from './format.js'

function metrics(name,m,job,slot){
 return '<article class="panel pad"><div class="spread"><h2>'+chip(slot,'green')+' '+esc(name)+'</h2><small>'+m.count+' 通有记录</small></div>'+
 '<div class="stats"><div>文字命中<strong>'+(m.judged?m.matched+' <small>/ '+m.judged+'</small>':'—<small> 无可判文字</small>')+'</strong></div><div>首声 P95<strong>'+millis(m.p95)+'</strong></div><div>抢答<strong>'+m.early+'</strong></div><div>执行失败<strong>'+m.failed+'</strong></div></div>'+
 '<p class="small">有结果 '+m.count+' 通，其中 '+(m.count-m.judged)+' 通无文字结论。首声按'+(job.paired?'双方共同':'本版')+'有效的 '+job.timed+' 个话轮计算。</p></article>'
}
function inspectionLink(r){
 if(!app.admin||r.scope!=='FIXED'||!r.rows.length)return ''
 const h=headline(r),s=origin()
 const route=s?.job===r.id&&s.candidate===r.candidate?backTo(s):'insight/'+r.id+'/'+(r.candidate||'B')
 const differences=r.paired?' · 行为退步 '+h.changed+' · 行为待核 '+(r.rows.length-h.compared):''
 const text=r.paired&&h.lost?'原规则 '+h.lost+' 项退步中有 '+h.errors+' 项来自执行失败。':''
 return '<section class="ix-notice"><div><strong>执行完成 '+h.firstPass+' / '+h.total+' · 失败 '+h.failed+
  differences+'</strong><p>'+text+(h.pending?'另有 '+h.pending+' 通待执行或缺测。':'')+'查看分母、实播录音、复核和同题变化。</p></div>'+
  link(route,'评测分析','wave','primary')+button('reportProof','本机核对 JSON','upload','ghost')+'</section>'
}
function showProgress(r){
 let message='后台正在执行，你可以离开页面，稍后从评测任务返回。'
 if(['PAUSED','PAUSING'].includes(r.status)||r.status==='RUNNING'&&r.notice)message=esc(r.notice)
 else if(r.mode==='INBOUND'&&r.status==='RUNNING')message='正在等待或处理来电。请在任务开始的 60 秒内拨入分机 '+app.phone.extension+'。'
 else if(r.status==='QUEUED')message='任务已经保存在队列中，轮到时自动开始。'
 return '<section class="panel pad"><div class="spread"><h2>'+state(r.status)+' '+r.finished+' / '+r.total+' 通</h2>'+
  '<div class="buttons">'+controls(r)+'</div></div><progress max="'+r.total+'" value="'+r.finished+'"></progress><p>'+message+'</p></section>'
}

function toolbar(r,{demo,live,canReuse,labeled,scope,running,enhanced}){
 const {id,candidate,plan}=r
 const canAnalyze=app.admin&&!running&&r.scope==='FIXED'
 const canListen=labeled&&scope.timing&&!running
 const actions=[],analysis=[],history=[]
 if(demo)actions.push(button('own','换成我的录音','upload','primary'))
 else if(live)actions.push(link('phone','电话接入','phone'))
 else{
  actions.push(button('repeat','再次评测','repeat'))
  if(canReuse)actions.push(button('compare','用此结果做基线','add','primary'))
 }
 const answer=canListen?link('labels/answers/'+id+'~'+candidate,'回答复核','ear'):''
 if(canListen)actions.push(link('labels/timing/'+id+'~'+candidate,'时序复核','wave'))
 if(!enhanced)actions.push(answer)
 if(canAnalyze&&!plan.basis&&!plan.selection)actions.push(button('saveFromReport','保存为方案','sets'))
 if(canAnalyze&&app.regressionEnabled&&canReuse)
  actions.push(link('regression/new/job~'+id+'~'+(plan.basis?'B':'A'),'创建回归计划','repeat','text'))
 if(canAnalyze){
  const assigned=new Set(plan.samples)
  if(app.samples.some(s=>assigned.has(s.id)&&['WAIT','PAUSE','REPLY','WAIT_REPLY'].includes(s.labelScope)))
   analysis.push(link('endpoint/'+id+'~'+candidate,'判停分析','wave'))
  if(app.trends)analysis.push(link('issues/'+id,'问题追踪','sets'))
 }
 if(!running&&!live){
  if(r.scope==='FIXED'&&r.paired&&plan.targets.length===2&&['COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED'].includes(r.status))
   analysis.push(link('listen/'+id,'同题复听','ear'))
  analysis.push(link('compare/'+id+comparisonParams(id,candidate),'多路同题与验收','jobs'))
  if(app.trends&&!demo)history.push(link('trends/job/'+id+'~'+(r.paired?candidate:'A'),'版本趋势','jobs'))
  history.push(link('calls/batch/'+id,'查看本批通话','ear'))
 }
 // 按操作意图分组，不依赖生成后 DOM 中的链接前缀。
 if(!enhanced)return {actionsHtml:actions.join(''),more:analysis.join('')+history.join('')}
 const menu='<details class="ivaExtra"><summary>更多操作</summary><div>'+actions.join('')+history.join('')+'</div></details>'
 return {actionsHtml:answer+analysis.join('')+menu,more:''}
}

// 默认只生成统计摘要，打开后再算分布和各题的判定依据。
function bindStatistics(report){
 const section=main.querySelector('[data-statistics]')
 if(!section)return
 section.ontoggle=()=>{
  if(!section.open)return
  section.ontoggle=null
  section.insertAdjacentHTML('beforeend',decisionPanel(report.scopeAnalysis))
  mountDistribution(section,report)
 }
}

export function renderOverview(r,context){
 const {demo,live,running,labeled,enhanced,scope,recognition,textOnly,recheck}=context
 const {paired:two}=r
 const {actionsHtml,more}=toolbar(r,context)
 const canReuse=context.canReuse
 const first=r.rows[0]
 const reg=r.rows.filter(regression),fixed=r.rows.filter(x=>x.change==='FIXED')
 const tips=demo?'<div class="hint demo">'+chip('离线示例','blue')+' 合成提示音与时序仅用于演示，不代表真实模型成绩。'+(r.plan.basis?'本次只复测上一版的退步项。':'候选版有意模拟一次超时、一次答错和两次迟答。')+'</div>':''
 const variants=r.plan.targets.length>2?'<div class="tabs" id="reportVersions">'+r.plan.targets.slice(1).map((id,i)=>{
  const letter=String.fromCharCode(66+i)
  return link('report/'+r.id+'/all?vs='+letter,'A 对 '+letter+' · '+r.names[id],null,letter===r.candidate?'selected':'ghost')
 }).join('')+'</div>':''
 const summary=enhanced?'<div id="reportBoard" aria-live="polite"></div>':''
 const scoreScope=!running&&r.scopeAnalysis?'<details class="panel ivaDecision" data-statistics><summary>样本与稳定性　'+
   r.scopeAnalysis.sampleCount+' 题 · '+r.scopeAnalysis.columns.map((c,i)=>(i?r.candidate:'A')+' '+c.inputs).join(' / ')+' 个独立输入'+(enhanced?'　P95 '+millis(r.a.p95)+' → '+millis(r.b.p95)+'（'+r.timed+' 轮）':'')+
   (r.scopeAnalysis.small?'　'+chip('小样预警','amber'):'')+'</summary></details>':''
 const stable=two&&canReuse?'<section class="panel resultBar"><div><span class="small">原规则</span><b>'+r.rows.length+' 组同题</b><span class="redText">'+reg.length+' 项退步</span><span class="greenText">'+fixed.length+' 项修复</span></div><div class="buttons">'+
 (reg.length?button('regSet','将全批退步项存为回归集','sets')+(demo?button('demo:'+r.id,'验证修复','repeat','primary'):button('retryReg','复测全批退步项','repeat','primary')):'')+'</div></section>':''
 const historyBlock=(!textOnly&&!running&&!live&&first?'<div class="'+(two?'grid':'')+'">'+metrics(r.names[first.a?.target]||'基线',r.a,r,'A')+(two?metrics(r.names[first.b?.target]||'候选',r.b,r,r.candidate):'')+'</div>':'')+stable
 const secondary=(!demo&&!live&&r.missing?.length?button('retryMissing','复测未完成项','repeat'):'')+(r.plan.basis?link('report/'+r.plan.basis,'查看原报告','back','text'):'')
 const notice=demo&&r.status==='PARTIAL'?'已保留模拟超时记录':r.notice
 const brief=routes[r.mode]+' · 计划 '+r.total+' 通 · '+(live?'自然来电单独归档':two?'按录音指纹、轮次配对':'基线已随任务保存')
 main.innerHTML=title(r.title,brief+(enhanced?' · '+(r.plan.rules||'规则未登记'):''),running?link('jobs','全部任务','jobs'):actionsHtml)+sourceNote(r.id,'report',r.candidate)+
 (!enhanced&&more?'<div class="buttons gap">'+more+'</div>':'')+tips+variants+
 inspectionLink(r)+
 (running?showProgress(r):enhanced&&r.status==='COMPLETED'&&!secondary&&!notice?'':'<div class="buttons gap">'+(demo&&r.status==='PARTIAL'?chip('示例已完成','green'):state(r.status))+'<span class="small">'+esc(notice)+'</span>'+secondary+'</div>')+
 recheck+holdoutNote(r.cohort)+(labeled&&!enhanced?ruleNote(r.plan.rules,r.plan.samples,!running):'')+
 recognitionTotals(r,recognition)+
 summary+
 (enhanced?'<div class="ivaScopeBar"><details class="panel ivaDecision"><summary>原规则　'+reg.length+' 项退步 · '+fixed.length+' 项修复　'+
  (r.a.judged+r.b.judged?'文字可核对':'无可判文字')+'</summary>'+ruleNote(r.plan.rules,r.plan.samples,true)+historyBlock+'</details>'+
 scoreScope+'</div>':historyBlock+scoreScope)+
 '<section class="panel ivaTable"><div class="panelHead"><h2>逐通复听</h2><div id="filters" class="tabs"></div></div><div id="reportScope"></div><div id="details"></div></section>'+
 '<details class="panel pad"><summary>指标口径与评测设置</summary>'+(recognition.size?'<p>识别题按确认的原片段回放。参考与终稿统一字宽和大小写后仅保留字母和数字，逐字比较。增、删、替换各算一次，整段相同才算命中。不会按助手回答补全终稿。</p>':'')+(textOnly?'':'<p>首声为客户首轮最后一个有效帧结束至助手首个有效帧的时间，负值标为抢答，超过 3 秒标为过慢。插话停声按旧回答音轨计算，超过 800 ms 标记为慢。未形成重叠单独列出。</p><p>内容按末轮文字是否包含预期短语判定，不能代替对合成语音的复听。没有判分文本时仅显示时序。失败、未知和人工意见各自保留。P95 采用线性插值。'+(demo?'示例时间为合成值。':'')+'</p>')+'<p>本批最高预留 $'+r.plan.estimate+' · '+r.plan.repeats+' 遍</p></details>'
 bindStatistics(r)
 if(!enhanced)return
 const extra=main.querySelector('.ivaExtra')
 extra.onkeydown=e=>{if(e.key==='Escape'){extra.open=false;extra.querySelector('summary').focus()}}
 extra.onfocusout=e=>{if(e.relatedTarget&&!extra.contains(e.relatedTarget))extra.open=false}
}
