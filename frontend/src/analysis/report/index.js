import {app,$,main,actions,esc,button,active,api} from '../../ui.js'
import {readInsights} from '../insights/data.js'
import {header,activeTag,matchesFilter,riskOrder,exportSummary} from '../insights/panel.js'
import {labelScopes} from '../../shared/label-rules.js'
import {readRecognition,recognitionFilters,byRecognition} from '../recognition.js'
import {recheckForReport} from '../../regression/recheck.js'
import {renderOverview} from './overview.js'
import {openReview} from './review.js'
import {bindRetest} from './retest.js'
import {pending} from './format.js'
import {detailTable} from './table.js'

let insights,source,loading=false
let report,filter='all',recognition=new Map(),textOnly=false
export async function loadReport(id,initial,rev,refresh=false){
 const choice=new URLSearchParams(location.hash.split('?')[1]).get('vs')||'B'
 const r=await api('jobs/'+encodeURIComponent(id)+'?candidate='+encodeURIComponent(choice))
 if(app.revision!==rev)return
 const updating=report?.id===id && refresh
 app.reportState={id:r.id,status:r.status,done:r.finished}
 report=r;filter=updating?filter:(initial||'all').split('?')[0]
 const demo=r.scope==='DEMO',live=r.scope==='LIVE',two=r.paired,running=active(r.status)||r.status==='PAUSED'
 insights=null;loading=false;source=null
 const canReuse=['COMPLETED','PARTIAL'].includes(r.status)
 const scope=labelScopes(r.plan.samples)
 const labeled=app.admin&&scope.any
 const ids=labeled&&scope.recognition.size&&!running?r.rows.filter(x=>scope.recognition.has(x.sample)).flatMap(x=>[x.a?.id,x.b?.id]):[]
 const [identified,recheck]=await Promise.all([readRecognition(ids,rev),recheckForReport(r)])
 if(app.revision!==rev)return
 recognition=identified;textOnly=scope.onlyText&&identified.size>0
 if(!recognition.size&&Object.hasOwn(recognitionFilters,filter))filter='all'
 const enhanced=labeled&&two&&!running&&r.scope==='FIXED'&&scope.timing
 renderOverview(r,{demo,live,running,labeled,enhanced,scope,canReuse,recognition,textOnly,recheck})
 bindRetest(r)
 draw()
 if(enhanced)readBoard()
}

function renderBoard(){
 if(insights&&$('#reportBoard'))$('#reportBoard').innerHTML=header(report,insights,filter,source)
}
async function readBoard(){
 const root=$('#reportBoard'),current=report,rev=app.revision
 if(!root||loading)return
 const alive=()=>app.revision===rev&&current===report&&root.isConnected
 loading=true
 const progress=(n,total)=>{root.innerHTML='<p class="ivaLoad" role="status">正在核对原声和复听依据'+(total?' · '+n+' / '+total+' 通':'')+'…</p>'}
 progress()
 try{
  const result=await readInsights(current,alive,progress)
  if(!alive()||!result)return
  insights=result
  const wanted=new URLSearchParams(location.hash.split('?')[1]).get('read')
  source=insights.assisted&&(wanted==='assisted'||!insights.hasHuman&&wanted!=='human')?'assisted':'human'
  const scroller=$('#details .listScroll'),top=scroller?.scrollTop||0
  const before=$('#details')?.contains(document.activeElement)?document.activeElement.dataset.act:null
  draw()
  if(top&&$('#details .listScroll'))$('#details .listScroll').scrollTop=top
  if(before)Array.from(main.querySelectorAll('#details [data-act]')).find(b=>b.dataset.act===before)?.focus({preventScroll:true})
 }catch(e){
  if(alive())root.innerHTML='<p class="warn">内容复核暂不可用，原报告仍可查看。'+esc(e.message)+button('reloadInsights','重新核对','repeat')+'</p>'
 }finally{if(alive())loading=false}
}
actions.reloadInsights=readBoard
function view(){
 const all=report.rows.map((r,i)=>({...r,i,d:insights?.[source].entries[i]}))
 if(matchesFilter(filter,null)!==null){
  if(!insights)return all
  return all.filter(x=>matchesFilter(filter,x.d)).sort((a,b)=>riskOrder(a.d)-riskOrder(b.d))
 }
 if(Object.hasOwn(recognitionFilters,filter))return all.filter(r=>byRecognition(r,filter,recognition))
 if(filter==='pending')return all.filter(pending)
 if(filter==='failed')return all.filter(r=>r.a?.status==='FAILED'||r.b?.status==='FAILED')
 return filter==='all'?all:all.filter(r=>r.change===filter)
}
function draw(){
 const r=report
 renderBoard()
 const filters=r.paired?{all:'全部',REGRESSED:'退步',pending:'待复听',FIXED:'修复',failed:'执行失败'}:{all:'全部',failed:'执行失败'}
 if(insights?.[source].stats.n){filters.focus='时序改善';filters.risk='优先复听'}
 $('#filters').innerHTML=Object.entries(filters).map(([v,n])=>button('filter:'+v,n,null,filter===v?'selected':'ghost')).join('')
 for(const b of main.querySelectorAll('#asrStats [data-act]')){
  const on=b.dataset.act==='filter:'+filter
  b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on))
 }
 const list=view()
 $('#reportScope').innerHTML=insights?activeTag(filter,list.length,source):''
 $('#details').innerHTML=detailTable(r,list,{recognition,textOnly,source})
}
actions.listen=idx=>{
 const focus=Number(idx)
 openReview(focus,{report,recognition,visible:view(),study:insights?.[source].entries[focus],source,draw})
}
function syncFilter(){
 history.replaceState(null,'','#report/'+report.id+'/'+filter+'?vs='+report.candidate+(source?'&read='+source:''))
 draw()
}
actions.gradeSource=k=>{
 if(!['assisted','human'].includes(k)||!insights?.[k])return
 source=k;syncFilter()
 document.querySelector('[data-act="gradeSource:'+k+'"]')?.focus({preventScroll:true})
}
actions.exportInsights=()=>exportSummary(view(),source,filter,insights[source].stats)
actions.filter=(k,el)=>{
 const fromBoard=el?.closest('#reportBoard')
 filter=k;syncFilter()
 const selected=fromBoard?document.querySelector('#reportBoard [data-act="filter:'+k+'"]'):$('#filters .selected,#asrStats .selected')
 selected?.focus({preventScroll:true})
 if(Object.hasOwn(recognitionFilters,k))$('#asrStats')?.scrollIntoView({block:'start'})
}
