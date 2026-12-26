import {app,main,modal,dialog,$,title,button,link,chip,empty,actions,go,api,esc,options,rows,state,busy,toast,routes} from '../ui.js'
import {defaults,key,subset,compatibleSeries,request,picker,filters,stamp} from './window.js'
import {recognitionOnly} from '../shared/asr-metrics.js'
import {chart,table,detailLink} from './chart.js'
import {matrix,matched,matrixRows,saveSelection,followup} from './matrix.js'
import {html,csv} from './export.js'

let data,w,v,result,rev,seq=0,open=false
const fresh=()=>rev===app.revision
const legacy=()=>w.scope==='V8'
const selected=()=>result?.segments[v.part]
const reset=()=>({part:-1,at:-1,filter:'',needle:'',page:0,checked:[],metric:'commonHit',notice:''})
const update=()=>{
 if(fresh())history.replaceState({...history.state,voiceTrends:{path:location.hash,w,v,open}},'')
}
export async function trends(kind,id,revision){
 if(!app.trends){main.innerHTML=empty('版本趋势已关闭','原始任务和快照仍可在对比页查看。',link('compare','对比与验收'));return}
 const [catalog,series]=await Promise.all([api('trends/options'),kind==='series'?api('trends/series/'+id):null])
 if(revision!==app.revision)return
 rev=revision;data=catalog;seq++;result=null
 const stored=history.state?.voiceTrends
 const prior=stored?.path===location.hash?stored:null
 w=prior?.w||(series?compatibleSeries(data.items,series):defaults(data.items,kind==='archive'?'V8':'',kind==='plan'?id:'',kind==='job'?id:''))
 open=prior?.open||false
 v=prior?.v||reset()
 main.innerHTML=title('版本趋势','沿同一组题次追踪变化，点开记录可比较两版并复听。',
  (w.plan?link('regression/plan/'+w.plan,'返回计划','back'):link('regression','回归计划','repeat'))+link('compare','对比与验收','jobs')+link('issues','跨批问题','jobs'))+
  '<div id="trendWindow"></div><div id="trendReport" aria-live="polite"></div>'
 await calculate(!!prior)
}
function editors(){
 $('#trendWindow').innerHTML=filters(data,w,open)
 $('#trendWindow').onchange=e=>{
  const field=e.target
  if(field.id==='trendSaved'){if(field.value)go('trends/series/'+field.value);return}
  if(field.name)busy(null,()=>change(field))
 }
}
async function change(field){
 const {name,value}=field
 if(name==='scope')w=defaults(data.items,value)
 else if(name==='plan')w=defaults(data.items,'FIXED',value)
 else if(name==='axis'&&value==='VERSION'){
  field.value=w.axis
  pick(true)
  return
 }else if(name==='axis')w.axis=value
 else if(name==='baseline')w.baseline=value?JSON.parse(value):null
 else{
  if(name==='limit'&&!value){field.value=w.limit;pick();return}
  w[name]=field.type==='checkbox'?field.checked:value
  if(name==='commonOnly'&&w.commonOnly)w.group=''
  if(name!=='commonOnly'||w.commonOnly){
   w.limit=w.limit||'10'
   w.lines=subset(data.items,w).slice(-Number(w.limit)).map(p=>p.line)
  }
  w.suite=''
 }
 await calculate()
}
function emptyResult(){
 if(!w.lines.length&&!data.items.some(p=>p.scope===w.scope)){
  return legacy()?empty('还没有历史批次','可先完成一次固定评测。',link('new','新建评测','add')+link('regression','回归计划')):
   empty('还没有可观察的固定评测','完成第一版采集并指定基线。示例、来电和自由对练单独保留。',link('regression','回归计划','repeat')+
    link(app.targets.length?'new':'targets',app.targets.length?'新建评测':'接入语音系统','add','primary')+(data.items.some(p=>p.scope==='V8')?link('trends/archive','观察旧版历史'):''))
 }
 return empty('此范围没有完整批次',w.from>w.to&&w.to?'开始日期晚于结束日期，请调整。':'请选择其他日期、题集或记录。',button('trendReset','重置筛选'))
}
async function calculate(restore=false){
 const ticket=++seq,root=$('#trendReport'),prior=selected()
 const was=prior&&[prior.commonTexts,prior.commonTurns]
 result=null
 if(!restore)v={...reset(),metric:legacy()&&['cost','passed','stops'].includes(v.metric)?'commonHit':v.metric}
 if(!restore&&w.axis==='TIME')v.at=-1
 editors();update()
 if(!w.lines.length){root.innerHTML=emptyResult();return}
 root.innerHTML='<p class="trLoading" role="status">正在按原始题次和话轮计算…</p>'
 try{
  const report=await api('trends',request(w))
  if(!fresh()||ticket!==seq)return
  result=report
  if(v.part<0||v.part>=report.segments.length)v.part=Math.max(0,report.segments.length-1)
  if(w.focus&&v.at<0){
   const part=result.segments.findIndex(g=>g.points.some(c=>key(c.point.line)===key(w.focus)))
   if(part>=0){v.part=part;v.at=selected().points.findIndex(c=>key(c.point.line)===key(w.focus))}
   delete w.focus
  }
  const s=selected()
  if(s){
   if(v.at<0||v.at>=s.points.length)v.at=s.points.length-1
   if(!restore&&v.metric==='commonHit'&&!s.commonTexts&&s.commonTurns)v.metric='p95'
   if(was&&was[0]!==s.commonTexts)v.notice='原共同文字 '+was[0]+' 题次'
   else if(was&&was[1]!==s.commonTurns)v.notice='原共同首声 '+was[1]+' 轮'
  }
  render()
 }catch(e){
  if(fresh()&&ticket===seq)root.innerHTML=empty('暂时无法计算',e.message,button('trendRefresh','重新计算'))
 }
}
function excluded(){
 const skipped=result.excluded
 if(!skipped.length)return ''
 const recent=skipped.filter(t=>t.reason.includes('更晚')).length
 return `<details class="panel pad trSkipped" ${recent||!selected()?'open':''}><summary>未进入主图的记录 · ${skipped.length}
  ${recent?chip('更晚的异常 '+recent+' 条','red'):''}</summary>
  ${rows(['配置','运行','未纳入原因','查看'],skipped.map(({point:p,reason})=>`<tr><td>${esc(p.system)}<p>${stamp(p.date)} · ${p.count} 题次</p></td><td>${state(p.status)}</td>
  <td>${esc(reason)}</td><td>${detailLink(p)}${p.parent?link('report/'+p.parent,'原任务',null,'text'):''}</td></tr>`).join(''),'trData')}</details>`
}
function render(){
 const seg=selected()
 const textOnly=seg?.points.every(x=>recognitionOnly(x.metrics))
 if(textOnly&&['p50','p95','stops'].includes(v.metric))v.metric='commonHit'
 if(v.metric==='cer'&&!seg?.points.some(x=>x.metrics.asrPlanned))v.metric='commonHit'
 const counts=result.segments.length
 const groups=result.segments.map((s,i)=>[String(i),'第 '+(i+1)+' 段 · '+s.points.length+' 条 · '+(s.reason||'起始')])
 const gate=seg?.points[0].point.gate
 const p=seg?.points[0].point
 const summary=seg?`<div class="spread trSubhead"><div class="buttons">
 ${counts>1?`<select aria-label="选择分段" id="trPart">${options(Object.fromEntries(groups),String(v.part))}</select>`:''}
 ${chip(legacy()?'V8 · 仅观察':w.commonOnly?'共同子集 · 仅探索':gate.assessment==='TIMING'?'仅测时序':textOnly?'原话识别':'内容与时序',w.commonOnly?'amber':'blue')}
 ${legacy()?'':`<small>${esc(routes[p.mode]||p.mode)} · ${gate.hearingPolicy==='STRICT'?'严格听评':'覆盖听评'}</small>`}
 <select id="trSuite" aria-label="题组">${options(Object.fromEntries([['','全部题组'],...result.suites.filter(Boolean).map(k=>[k,k])]),w.suite)}</select>
 </div><div class="buttons">${(legacy()?'':button('trIssues','按问题看','jobs'))+button('trHtml','导出 HTML')+button('trCsv','导出 CSV')}</div></div>
 ${counts>1?`<p class="small">分为 ${counts} 段，各段单独取交集。${esc(seg.reason)}</p>`:''}
 ${seg.warning?`<p class="regWarn">${esc(seg.warning)}</p>`:''}`:''
 $('#trendReport').innerHTML=summary+(seg?.planned?
  `<section id="trChart" class="panel"></section>
  <details id="trDetails" class="panel trBreakdown" ${v.details?'open':''}><summary>各条记录的执行、覆盖与指标明细 · ${seg.points.length} 条</summary>
  <p class="small">文字覆盖按有判定的题次除以所选题次计算。两版差值按这两条记录的共同分母计算，可能与主图不同。${legacy()?'旧记录只显示原报告支持的指标。':'当前听评结果会更新，历史自动报告保留原结论。'}</p>
  <div id="trendTable"></div></details><div id="trQuestions"></div>`:emptyResult())+excluded()
 const part=$('#trPart')
 if(part)part.onchange=()=>{v={...reset(),metric:v.metric,part:+part.value};v.at=selected().points.length-1;render()}
 const suite=$('#trSuite')
 if(suite)suite.onchange=()=>{w.suite=suite.value;calculate()}
 if(!seg?.planned){update();return}
 $('#trDetails').ontoggle=e=>{v.details=e.currentTarget.open;update()}
 draw()
}
function graph(){
 const host=$('#trChart'),x=host.querySelector('.trPlot')?.scrollLeft||0
 host.innerHTML=chart(selected(),{...v,axis:w.axis},legacy())
 const plot=host.querySelector('.trPlot')
 if(plot){
  plot.scrollLeft=x
  const node=plot.querySelector('.on')
  if(node){
   const rect=node.getBoundingClientRect(),box=plot.getBoundingClientRect()
   if(rect.left<box.left||rect.right>box.right)plot.scrollLeft+=rect.left-box.left-(box.width-rect.width)/2
  }
 }
 $('#trendMetric').onchange=e=>{v.metric=e.target.value;graph();update();$('#trendMetric').focus({preventScroll:true})}
 host.onclick=e=>{
  const p=e.target.closest('[data-point]')
  if(p)move(+p.dataset.point)
 }
 host.onkeydown=e=>{
  const p=e.target.closest('[data-point]')
  if(!p||!['Enter',' ','ArrowLeft','ArrowRight'].includes(e.key))return
  e.preventDefault()
  const index=+p.dataset.point+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)
  if(index>=0&&index<selected().points.length)move(index,true)
 }
}
function draw(){
 const seg=selected()
 graph()
 $('#trendTable').innerHTML=table(seg,legacy(),v.at,data.items)
 $('#trQuestions').innerHTML=matrix(seg,v,legacy())
 $('#trColumn').onchange=e=>{move(+e.target.value);$('#trColumn').focus({preventScroll:true})}
 $('#trFilter').onchange=e=>{v.filter=e.target.value;resetRows()}
 $('#trSearch').oninput=e=>{v.needle=e.target.value;resetRows()}
 $('#trRows').onchange=e=>{
  if(e.target.matches('[data-row]')){
   const i=Number(e.target.dataset.row)
   v.checked=e.target.checked?[...v.checked,i]:v.checked.filter(k=>k!==i)
   checks()
  }
 }
 rowList()
}
function checks(){
 if($('#trPicked')){
  $('#trPicked').textContent='已选 '+v.checked.length+' 个题次'
  for(const key of ['trendSet','trendRetry','trendNone'])$('#trendMatrix [data-act='+key+']').disabled=!v.checked.length
 }
 update()
}
function rowList(){
 const seg=selected()
 $('#trRows').innerHTML=matrixRows(seg,v,legacy())
 const box=$('.trMatrix')
 if(box){
  for(const row of box.querySelectorAll('tr'))row.cells[v.at+1]?.classList.add('trHighlight')
  const col=box.querySelector('.trHighlight')
  if(col)box.scrollLeft=Math.max(0,col.offsetLeft+col.offsetWidth-box.clientWidth+22)
 }
 checks()
}
function move(i,focus=false){
 if(i!==v.at){v.at=i;v.checked=[];v.page=0;draw()}
 if(focus)$('#trChart .on')?.focus({preventScroll:true})
}
function resetRows(){v.page=0;v.checked=[];rowList()}
actions.trendRefresh=()=>calculate()
actions.trendPoint=i=>{move(+i);$('#trChart').scrollIntoView({block:'nearest'})}
actions.trendIssues=()=>{
 v.filter='issue';v.needle='';v.page=0;v.checked=[];draw()
 $('#trendMatrix').scrollIntoView({block:'start'});$('#trFilter').focus({preventScroll:true})
}
actions.trendReset=()=>{w=defaults(data.items,w.scope);open=false;return calculate()}
actions.trendMore=()=>{open=!open;editors();update();$('[data-act=trendMore]').focus({preventScroll:true})}
actions.trendClear=()=>{v.filter='';v.needle='';$('#trFilter').value='';$('#trSearch').value='';resetRows()}
actions.trendCheck=()=>{v.checked=matched(selected(),v).map(e=>e.i);rowList()}
actions.trendNone=()=>{v.checked=[];rowList()}
actions.trPage=step=>{v.page+=Number(step);rowList();$('#trendMatrix').scrollIntoView({block:'start'})}
actions.trendSet=()=>saveSelection(selected(),v)
actions.trendRetry=()=>{
 const old=seq,chosen=v.checked,at=v.at
 return followup(selected(),v,()=>fresh()&&old===seq&&chosen===v.checked&&at===v.at)
}
actions.trHtml=()=>html(result,v.metric)
actions.trCsv=()=>csv(result)
actions.trendCompare=target=>{
 const seg=selected(),current=seg.points[v.at].point
 const against=target==='base'?seg.reference:seg.points[v.at-1].point
 const request={lines:[against.line,current.line],gate:current.gate,suite:w.suite,range:'ALL'}
 history.pushState({voiceComparison:{path:'#compare',request,candidate:1}},'','#compare')
 go('compare')
}
actions.trendSave=()=>{
 if(!app.admin)return actions.unlock()
 if(!selected())throw new Error('请先选好记录')
 dialog('保存观察系列',`<form id="saveTrend"><p>保存本次 ${w.lines.length} 条记录的顺序、基线和口径。重新打开会纳入后来的听评，不会发起评测。</p>
 <label>系列名称<input name="name" required maxlength="100" autofocus></label><div class="buttons end"><button class="primary">保存系列</button></div></form>`)
 $('#saveTrend').onsubmit=e=>{
  e.preventDefault()
  const title=e.currentTarget.elements.name.value
  busy(e.submitter,async()=>{
   const {id}=await api('trends/series',{title,request:request(w)})
   if(!fresh())return
   modal.close();toast('已保存观察系列');go('trends/series/'+id)
  })
 }
}
actions.trendPick=()=>pick()
function pick(version=false){
 const list=subset(data.items,w,true).reverse()
 const index=new Map(data.items.map(p=>[key(p.line),p]))
 let chosen=w.lines.map(l=>index.get(key(l))).filter(Boolean)
 const perVersion=version||w.axis==='VERSION'
 dialog('选择记录与顺序',`<p>${perVersion?'请确认所选记录属于同一系统系列。按当前顺序排列版本，同版重跑会按版本 ID 合并。':'按运行时间排序，局部复测和补跑另列。'}</p>
 <div class="buttons"><input type="search" id="pickSearch" placeholder="批次、版本或日期" aria-label="筛选记录">
 <button id="pickClear">清空</button><button id="pickAll">选中匹配项</button>
 ${perVersion?'<button id="pickSort">按版本名自然排序</button>':''}</div>
 <div id="trPicker"></div><div class="buttons end">${button('close','取消')}<button class="primary" id="useSeries">${perVersion?'确认系列与版本顺序':'应用所选记录'}</button></div>`,'trendDialog')
 const mount=$('#trPicker')
 function refresh(){
  const pos=Array.from(mount.querySelectorAll('.pickScroll'),x=>x.scrollTop)
  mount.innerHTML=picker(list,chosen,w,$('#pickSearch').value)
  mount.querySelectorAll('.pickScroll').forEach((x,i)=>{x.scrollTop=pos[i]||0})
  $('#useSeries').disabled=!chosen.length||chosen.length>100
 }
 $('#pickSearch').oninput=refresh
 $('#pickClear').onclick=()=>{chosen=[];refresh()}
 $('#pickAll').onclick=()=>{
  const available=Array.from(mount.querySelectorAll('[data-pick]'),c=>index.get(c.dataset.pick))
  chosen=[...new Set([...chosen,...available])]
  if(chosen.length>100)toast('最多选择 100 条记录')
  refresh()
 }
 if(perVersion)$('#pickSort').onclick=()=>{chosen.sort((a,b)=>a.system.localeCompare(b.system,'zh-CN',{numeric:true}));refresh()}
 mount.onchange=e=>{
  const row=index.get(e.target.dataset.pick)
  if(!row)return
  chosen=e.target.checked?[...chosen,row]:chosen.filter(p=>p!==row)
  refresh()
  Array.from(mount.querySelectorAll('[data-pick]')).find(c=>c.dataset.pick===key(row.line))?.focus({preventScroll:true})
 }
 mount.onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.remove!=null)chosen.splice(+b.dataset.remove,1)
  if(b.dataset.move!=null){const i=+b.dataset.move;[chosen[i],chosen[i-1]]=[chosen[i-1],chosen[i]]}
  refresh()
 }
 $('#useSeries').onclick=()=>{
  w.lines=chosen.map(p=>p.line);w.limit='';w.axis=perVersion?'VERSION':'TIME';w.suite=''
  modal.close();calculate()
 }
 refresh()
}

// 传递趋势实际纳入的版本与题次标识。问题页按采集时间重排，不把版本显示顺序当成时间。
actions.trIssues=()=>{
 const seg=selected()
 if(!fresh()||!seg||legacy())return
 const lines=seg.points.map(c=>c.point.line)
 const runs=[...new Set(seg.rows.flatMap(r=>r.cells.map(c=>c.id).filter(Boolean)))]
 history.pushState({issueWindow:{lines,runs}},'','#issues/window')
 go('issues/window')
}
