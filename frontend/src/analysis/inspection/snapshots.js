import {download} from '../../shared/export.js'
import {scopeFor,sameScope,scopeText} from './provenance/scope.js'
import {consistent} from './provenance/consistency.js'
import {archiveRows,snapshotHeader} from './provenance/snapshots.js'
import {api,busy,dialog,modal,esc,toast,link} from '../../ui.js'
import {btn,info,summary,ms,dollars} from './format.js'
import {slot,pairName} from './range/selection.js'
import {decisions,playback,steadyState} from './data.js'

export function archiveActions(ctx){
 const v=ctx.view
 const locked=!steadyState(v.job.status)||ctx.prior&&!steadyState(ctx.prior.job.status)
 const blocker=locked?'任务运行或暂停中，结束后才能冻结证据。':ctx.referenceNote?'比较基线不可用，请先重新选择。':''
 return '<section class="panel ix-box">'+summary('保留本次验证依据 · '+pairName(v)+' · 检查 '+slot(ctx)+' 版','固定当前检查一侧的原始投递、实播听点、用例指纹、人工意见和复核器版本。正式放行另走对比与验收。',
    (blocker?'<button type="button" disabled data-ix="freeze">预览证据快照</button>':btn('freeze','预览证据快照','secondary','check'))+
    btn('saved','查看已存记录','ghost','jobs'))+(blocker?info(blocker,'warn'):'')+
    info('已存记录不跟随新的人工意见变化。逐轮意见与机器候选分开记录。未确认的建议不计作人工结论。')+
    '<div class="ix-under">'+link('compare/'+v.job.id,'对比与验收','jobs','text')+'</div></section>'
}
function render(side,heading){
 const x=side.count
 const label=(name,value)=>'<div><small>'+name+'</small><strong>'+value+'</strong></div>'
 const versions=[...new Set(side.calls.flatMap(c=>c.proof?.turns?.map(t=>t.judge?t.model+' · '+t.judge:'')||[]).filter(Boolean))]
 const readers=[...new Set(side.calls.map(c=>c.proof?.reader).filter(Boolean))]
 const alarms=[x.failed?'有执行失败':'',x.reused?'引用了历史投递':'',x.done<x.planned?'部分投递未完成':'',
    x.verified<x.done?'缺少可核双轨':'',x.reviewed<x.expected||!x.expected?'缺少人工内容结论':'',
    x.serious?'有人工确认的答错对象、无回答或无依据事实及承诺':'',
    !x.timed?'无有效延迟对照':'',versions.length>1?'存在多个裁判版本':''].filter(Boolean)
 return '<h3>'+heading+' · '+esc(side.slot)+' 版</h3><p>'+esc(Object.values(side.versions||{}).join(' / ')||'目标版本未知')+'</p>'+
  '<div class="ix-lineage">'+label('执行失败',x.failed+' / '+x.planned)+label('人工可判',x.expected?x.reviewed+' / '+x.expected:'— · 无分母')+
   label('重点错误',x.serious+' 轮')+label('有效回答 P95',ms(x.p95))+'</div>'+
  info('判据 '+(side.rules||'未知')+' · 计划 '+x.planned+' 通 · 独立输入 '+(x.independent??'未知')+' · 已测 '+(x.measured??'未知')+' 轮 · 需答 '+x.expected+' 轮 · 留有意见 '+(x.annotated??'未知')+' 轮 · 仍待核 '+(x.expected-x.reviewed)+' 轮。')+
  info('完成 '+x.done+' 通，实际双轨核验 '+x.verified+' 通，引用 '+x.reused+' 通。原抢答 '+x.early+' 通。人工有效 '+x.correct+' 轮，延迟可计 '+x.timed+' 轮。已知费用 '+dollars(x.cost)+'，待核 '+x.costUnknown+' 项。')+
  (alarms.length?info(alarms.join('，')+'。','warn'):'')+
  '<details class="ix-details"><summary>核对保存时的逐题依据</summary><p>'+esc(side.mode+' · '+side.rules+' · '+side.path)+'</p>'+
   '<p>计划 '+esc(side.plan)+'</p><p>定位版本 '+esc(readers.join('，')||'无')+'</p><p>复核器 '+esc(versions.join('，')||'无')+'</p>'+
   '<div class="ix-table"><table><thead><tr><th>题次</th><th>原判</th><th>逐轮记录</th><th>来源</th></tr></thead><tbody>'+
   side.calls.map(c=>'<tr><td>第 '+c.number+' 题 · 第 '+c.round+' 遍<small>'+esc(c.fingerprint||'指纹未知')+'</small></td><td>'+esc(c.result||c.status)+
    (c.imported?'<small>历史投递</small>':'')+'</td><td>'+(c.proof?.turns||[]).map(t=>'<div>第 '+t.turn+' 轮 · 要点 v'+t.rubric+
     ' · '+(t.revision?'人工 v'+t.revision+' '+esc(decisions[t.decision]):'待人工核对')+
     '<small>末音 '+ms(t.endMs)+' · 首声 '+ms(t.voiceMs)+' · 要点 '+ms(t.usefulMs)+' · 结果 '+ms(t.keyMs)+' · '+esc(playback[t.playback]||'尚未确认')+'</small>'+
     (t.machine?'<small>机器候选 · '+esc(t.model)+' '+(t.guarded?'受限，不计入':esc(decisions[t.machine]))+'</small>':'')+'</div>').join('')+
    '</td><td>'+(c.proof?link('trace/'+c.run,'原时间轴','wave','text'):'缺证')+'<small>'+esc(c.run||'无投递')+'</small><small>来源 '+esc(c.proof?.source||'未知')+'</small><small>'+esc(c.proof?.missing||'')+'</small></td></tr>').join('')+
  '</tbody></table></div></details>'
}

function reconnect(ctx,host,reason){
 host.innerHTML=info(reason,'warn')+btn('refresh','刷新并重新核对','secondary','repeat')
 host.querySelector('button').onclick=()=>{modal.close();ctx.root.querySelector('[data-ix=refresh]').click()}
}
export async function showArchive(ctx,action,id,anchor){
 const v=ctx.view,scope=scopeFor(ctx),ticket=++ctx.intent,previous=modal.querySelector('#dlg-title')
 const {job,candidate,slot:column,baseline}=scope
 const request={job,candidate,slot:column,baseline}
 const active=()=>ctx.alive()&&ticket===ctx.intent&&ctx.tab==='verify'&&ctx.view===v&&sameScope(scopeFor(ctx),scope)
 const stillHere=()=>active()&&modal.querySelector('#dlg-title')===previous&&(!previous||modal.open)
 const all=action==='history'
 if(action==='saved'||all){
  const offset=Number(id||0)
  const query=new URLSearchParams(all?{job}:request)
  if(offset)query.set('offset',String(offset))
  if(anchor)query.set('anchor',anchor)
  const list=await api('inspections/snapshots?'+query)
  if(!stillHere())return
  dialog(all?'本批全部范围':'当前范围的证据快照',archiveRows(list,scope,all,offset),'ix-dialog')
  modal.scrollTop=0
  for(const b of modal.querySelectorAll('[data-ix]'))b.onclick=()=>busy(b,()=>{
   const [command,key]=b.dataset.ix.split(':')
   return showArchive(ctx,command,key,key!=null&&command===action?anchor||list[0]?.id:null)
  })
  return
 }
 const preview=action==='freeze'
 if(preview&&ctx.referenceNote)throw Error('请先核对比较基线')
 const url='inspections/snapshot/'+encodeURIComponent(id||'')
 const snap=preview?await api('inspections/snapshot/preview',request):await api(url)
 if(!stillHere())return
 if(snap.current?.job!==scope.job||snap.scope?.job&&snap.scope.job!==scope.job)throw Error('快照批次不一致，已停止显示')
 if(preview&&(!sameScope(snap.scope,scope)||snap.current.slot!==scope.slot||
    (snap.baseline?.job||'')!==scope.baseline||snap.baseline&&snap.baseline.slot!==scope.slot||!consistent(snap,ctx))){
  dialog('预览依据与当前页面不一致','<div class="ix" id="ixMismatch"></div>','ix-dialog')
  reconnect(ctx,modal.querySelector('#ixMismatch'),'批次、版本、基线或逐轮意见已变化，不能按旧页面保存。')
  return
 }
 const defaultTitle=scopeText(scope)+' · '+v.job.title
 dialog(preview?'核对本次证据范围':'保存时的验证依据','<div class="ix">'+snapshotHeader(snap,scope,preview)+
  info('只记录事实和复核版本，不修改正式验收结论。听点按录音绝对位置记录。')+
  render(snap.current,'本次')+(snap.baseline?render(snap.baseline,'基线'):'')+
  '<p class="ix-fingerprint">证据摘要 '+esc(snap.revision||'未知')+'</p>'+
  '<button type="button" id="ixExportProof">导出本机证据 JSON</button>'+
  (preview?'<form id="ixSaveProof"><label>记录名称<input name="title" required maxlength="150" value="'+esc(defaultTitle.slice(0,150))+'"></label>'+
   '<button class="primary" type="submit">保存证据快照</button></form>':'')+'</div>','ix-dialog')
 modal.scrollTop=0
 modal.querySelector('#ixExportProof').onclick=()=>download(preview?'预览依据':'保存时证据',snap)
 if(!preview){
  const host=modal.querySelector('#ixApplicability')
  try{
   const report=await api(url+'/applicability')
   if(!active()||!host.isConnected)return
   host.dataset.state=report.status
   host.innerHTML=(report.status==='LEGACY'?'':info(report.reason,report.status==='CURRENT'?'':'warn'))+
     (report.status!=='CURRENT'?btn('refresh','刷新当前选择并核对','secondary','repeat'):'')+
     (report.changes?.length?'<details><summary>查看变化 '+report.changes.length+' 项</summary>'+
      report.changes.map(reason=>info(reason)).join('')+'</details>':'')
   const refresh=host.querySelector('button')
   if(refresh)refresh.onclick=()=>{modal.close();ctx.root.querySelector('[data-ix=refresh]').click()}
  }catch{if(active()&&host.isConnected)host.textContent='当前适用性未核实。以上仅为保存时的依据。'}
  return
 }
 const form=modal.querySelector('#ixSaveProof')
 form.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   if(!active()||!form.isConnected)return
   try{
    const saved=await api('inspections/snapshot',{scope:request,revision:snap.revision,title:form.elements.title.value})
    if(active()&&form.isConnected){toast('已保存本次记录');await showArchive(ctx,'archive',saved.id)}
   }catch(error){
    if(!active()||!form.isConnected)return
    if([400,409].includes(error.status))reconnect(ctx,form,error.message)
    else throw error
   }
  })
 }
}
