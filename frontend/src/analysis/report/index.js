import {audioRows,evidenceBar,exportPlayout} from '../playout/report.js'
import {reportProof} from '../inspection/provenance/exports.js'
import {sourceParams} from '../inspection/provenance/navigation.js'
import {guardList} from '../../shared/list-visit.js'
import {restoreRow} from '../../shared/position.js'
import {app,$,main,actions,esc,button,active,api,empty} from '../../ui.js'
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

let insights,source,loading=false,unavailable=''
let report,filter='all',recognition=new Map(),textOnly=false
export async function loadReport(id,initial,rev,refresh=false){
 if(/^mr-[a-f0-9]{32}$/.test(id)){
  const screen=await import('../../replay/report.js')
  if(app.revision===rev)await screen.mediaReport(id.slice(3),rev)
  return
 }
 const choice=new URLSearchParams(location.hash.split('?')[1]).get('vs')||'B'
 const r=await api('jobs/'+encodeURIComponent(id)+'?candidate='+encodeURIComponent(choice))
 if(app.revision!==rev)return
 if(r.id!==id||r.paired&&r.candidate!==choice)throw Error('报告批次或对照版本已变化，请重新选择。')
 const updating=report?.id===id && refresh
 app.reportState={id:r.id,status:r.status,done:r.finished}
 const nextFilter=updating?filter:(initial||'all').split('?')[0]
 const demo=r.scope==='DEMO',live=r.scope==='LIVE',two=r.paired,running=active(r.status)||r.status==='PAUSED'
 const canReuse=['COMPLETED','PARTIAL'].includes(r.status)
 const scope=labelScopes(r.plan.samples)
 const labeled=app.admin&&scope.any
 const ids=labeled&&scope.recognition.size&&!running?r.rows.filter(x=>scope.recognition.has(x.sample)).flatMap(x=>[x.a?.id,x.b?.id]):[]
 const [identified,recheck]=await Promise.all([readRecognition(ids,rev),recheckForReport(r)])
 if(app.revision!==rev)return
 report=r;filter=nextFilter
 recognition=identified;textOnly=scope.onlyText&&identified.size>0
 insights=null;loading=false;source=null;unavailable=''
 const enhanced=labeled&&two&&!running&&r.scope==='FIXED'&&scope.timing
 renderOverview(r,{demo,live,running,labeled,enhanced,scope,canReuse,recognition,textOnly,recheck})
 bindRetest(r,view,()=>filter!=='all')
 if(enhanced)readBoard()
 draw()
}

function renderBoard(){
 if(insights?.[source]&&$('#reportBoard'))$('#reportBoard').innerHTML=header(report,insights,filter,source)
}
async function readBoard(){
 const root=$('#reportBoard'),current=report,rev=app.revision
 if(!root||loading)return
 const alive=()=>app.revision===rev&&current===report&&root.isConnected
 loading=true;unavailable=''
 const progress=(n,total)=>{root.innerHTML='<p class="ivaLoad" role="status">正在核对原声和复听依据'+(total?' · '+n+' / '+total+' 通':'')+'…</p>'}
 progress()
 try{
  const result=await readInsights(current,alive,progress)
  if(!alive()||!result)return
  insights=result
  const wanted=new URLSearchParams(location.hash.split('?')[1]).get('read')
  if(wanted==='assisted'&&!insights.assisted){
   unavailable='原 AI 辅助观察依据已不完整，未切换到人工口径。'
   root.innerHTML='<p class="warn">'+unavailable+button('gradeSource:human','改用人工复核')+button('reloadInsights','重新核对')+'</p>'
   source=null
  }else source=insights.assisted&&(wanted==='assisted'||!insights.hasHuman&&wanted!=='human')?'assisted':'human'
  const scroller=$('#details .listScroll'),top=scroller?.scrollTop||0
  const before=$('#details')?.contains(document.activeElement)?document.activeElement.dataset.act:null
  const anchored=$('#details')?.contains(document.activeElement)
  draw()
  if(top&&$('#details .listScroll'))$('#details .listScroll').scrollTop=top
  if(!before&&(anchored||!top&&document.activeElement===main))restoreRow(main,false)
  if(before)Array.from(main.querySelectorAll('#details [data-act]')).find(b=>b.dataset.act===before)?.focus({preventScroll:true})
 }catch(e){
  if(alive()){unavailable='复核依据暂不可用，请重新核对或清空筛选。';root.innerHTML='<p class="warn">内容复核暂不可用，原报告仍可查看。'+esc(e.message)+button('reloadInsights','重新核对','repeat')+'</p>'}
 }finally{if(alive()){loading=false;if(unavailable)draw()}}
}
actions.reloadInsights=readBoard
function unavailableReason(){
 if(Object.hasOwn(recognitionFilters,filter)&&!recognition.size)return '当前批次缺少识别依据，未切换至全部记录。'
 if(matchesFilter(filter,null)===null||insights?.[source])return ''
 return unavailable||(loading?'正在核对筛选所需的复核依据…':'此筛选所需的复核依据不可用，请清空条件或稍后重试。')
}
function view(){
 if(unavailableReason())return []
 const all=report.rows.map((r,i)=>({...r,i,d:insights?.[source]?.entries[i]}))
 const audio=audioRows(all,filter)
 if(audio)return audio
 if(matchesFilter(filter,null)!==null){
  return all.filter(x=>matchesFilter(filter,x.d)).sort((a,b)=>riskOrder(a.d)-riskOrder(b.d))
 }
 if(Object.hasOwn(recognitionFilters,filter))return all.filter(r=>byRecognition(r,filter,recognition))
 if(filter==='pending')return all.filter(pending)
 if(filter==='failed')return all.filter(r=>r.a?.status==='FAILED'||r.b?.status==='FAILED')
 return filter==='all'?all:all.filter(r=>r.change===filter)
}
function reportPath(candidate){
 const wanted=source||new URLSearchParams(location.hash.split('?')[1]).get('read')
 return '#report/'+report.id+'/'+encodeURIComponent(filter)+'?vs='+candidate+
  (['human','assisted'].includes(wanted)?'&read='+wanted:'')+(sourceParams()?'&'+sourceParams():'')
}
function draw(){
 const r=report
 main.querySelectorAll('#reportVersions a').forEach((el,i)=>{el.hash=reportPath(String.fromCharCode(66+i))})
 renderBoard()
 const filters=r.paired?{all:'全部',REGRESSED:'退步',pending:'待复听',FIXED:'修复',failed:'执行失败'}:{all:'全部',failed:'执行失败'}
 if(insights?.[source]?.stats.n){filters.focus='时序改善';filters.risk='优先复听'}
 $('#filters').innerHTML=Object.entries(filters).map(([v,n])=>button('filter:'+v,n,null,filter===v?'selected':'ghost')).join('')
 for(const b of main.querySelectorAll('#asrStats [data-act]')){
  const on=b.dataset.act==='filter:'+filter
  b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on))
 }
 const list=view()
 const reason=unavailableReason()
 const summary=insights?.[source]&&activeTag(filter,list.length,source)
 $('#reportScope').innerHTML=evidenceBar(r,list,filter)+(summary||(filter!=='all'&&!reason?'<div class="ivaActive">当前筛选 '+list.length+' 题次'+button('filter:all','清除','close','text')+'</div>':''))
 const controls=[]
 for(const key of ['repeat','compare','exportInsights','reportProof','exportPlayout']){
  const el=main.querySelector('[data-act="'+key+'"]')
  if(!el)continue
  el.disabled=!list.length||!!reason
  controls.push(el)
  if(key==='exportInsights'||key==='reportProof'||key==='exportPlayout')continue
  const multiple=r.plan.targets.length>2
  const repeat=multiple?'整批复测 · '+r.plan.targets.length+' 个版本':'再次评测'
  const again=multiple?'复测 A 对 '+r.candidate:'复测筛选结果'
  el.lastChild.textContent=filter==='all'?(key==='repeat'?repeat:'用此结果做基线'):
   (key==='repeat'?again:'用筛选结果做基线')+' · '+list.length+' 题次'
 }
 if(!reason&&filter!=='all'){
  const keys=list.map(row=>JSON.stringify([row.sample,row.round,row.a?.id,row.b?.id]))
  guardList($('#reportScope'),keys,controls)
 }
 $('#details').innerHTML=reason?empty('尚未取得原筛选范围',reason,button('filter:all','清空筛选')):detailTable(r,list,{recognition,textOnly,source})
}
actions.listen=idx=>{
 const focus=Number(idx)
 openReview(focus,{report,recognition,visible:view(),study:insights?.[source]?.entries[focus],source,draw})
}
function syncFilter(){
 history.replaceState({workTab:app.workTab.id},'',reportPath(report.candidate))
 draw()
}
actions.gradeSource=k=>{
 if(!['assisted','human'].includes(k)||!insights?.[k])return
 source=k;unavailable='';syncFilter()
 document.querySelector('[data-act="gradeSource:'+k+'"]')?.focus({preventScroll:true})
}
actions.exportPlayout=()=>exportPlayout(report,view())
actions.reportProof=()=>reportProof(report,view(),filter,source)
actions.exportInsights=()=>exportSummary(view(),source,filter,insights[source].stats)
actions.filter=(k,el)=>{
 const fromBoard=el?.closest('#reportBoard')
 filter=k;syncFilter()
 const selected=fromBoard?document.querySelector('#reportBoard [data-act="filter:'+k+'"]'):$('#reportScope .po-report .selected,#filters .selected,#asrStats .selected')
 selected?.focus({preventScroll:true})
 if(Object.hasOwn(recognitionFilters,k))$('#asrStats')?.scrollIntoView({block:'start'})
}
