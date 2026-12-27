import {api,busy,dialog,modal,esc,toast,link} from '../../ui.js'
import {btn,info,summary,ms,ids,dollars} from './format.js'
import {slot} from './range/selection.js'
import {decisions,playback,steadyState} from './data.js'

export function archiveActions(ctx){
 const v=ctx.view
 const locked=!steadyState(v.job.status)||ctx.prior&&!steadyState(ctx.prior.job.status)
 const blocker=locked?'任务运行或暂停中，结束后才能冻结证据。':ctx.referenceNote?'比较基线不可用，请先重新选择。':''
 return '<section class="panel ix-box">'+summary('保留本次验证依据 · '+slot(ctx)+' 版','固定当前检查一侧的原始投递、实播听点、用例指纹、人工意见和复核器版本。正式放行另走对比与验收。',
    (blocker?'<button type="button" disabled data-ix="freeze">预览证据快照</button>':btn('freeze','预览证据快照','secondary','check'))+
    btn('saved','查看已存记录','ghost','jobs'))+(blocker?info(blocker,'warn'):'')+
    info('已存记录不跟随新的人工意见变化。快照排除未核听点和未经人工确认的模型建议。')+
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
 return '<h3>'+heading+' · '+esc(side.slot)+' 版</h3><p>'+esc(Object.values(side.versions).join(' / '))+'</p>'+
  '<div class="ix-lineage">'+label('执行失败',x.failed+' / '+x.planned)+label('人工可判',x.reviewed+' / '+x.expected)+
   label('重点错误',x.serious+' 轮')+label('有效回答 P95',ms(x.p95))+'</div>'+
  info('完成 '+x.done+' 通，实际双轨核验 '+x.verified+' 通，引用 '+x.reused+' 通。原抢答 '+x.early+' 通。人工有效 '+x.correct+' 轮，延迟可计 '+x.timed+' 轮。已知费用 '+dollars(x.cost)+'，待核 '+x.costUnknown+' 项。')+
  (alarms.length?info(alarms.join('，')+'。','warn'):'')+
  '<details class="ix-details"><summary>核对保存时的逐题依据</summary><p>'+esc(side.mode+' · '+side.rules+' · '+side.path)+'</p>'+
   '<p>计划 '+esc(side.plan)+'</p><p>定位版本 '+esc(readers.join('，')||'无')+'</p><p>复核器 '+esc(versions.join('，')||'无')+'</p>'+
   '<div class="ix-table"><table><thead><tr><th>题次</th><th>原判</th><th>逐轮记录</th><th>来源</th></tr></thead><tbody>'+
   side.calls.map(c=>'<tr><td>第 '+c.number+' 题 · 第 '+c.round+' 遍<small>'+ids(c.fingerprint)+'</small></td><td>'+esc(c.result||c.status)+
    (c.imported?'<small>历史投递</small>':'')+'</td><td>'+(c.proof?.turns||[]).map(t=>'<div>第 '+t.turn+' 轮 · 要点 v'+t.rubric+
     ' · '+(t.revision?'人工 v'+t.revision+' '+esc(decisions[t.decision]):'待人工核对')+
     '<small>末音 '+ms(t.endMs)+' · 首声 '+ms(t.voiceMs)+' · 要点 '+ms(t.usefulMs)+' · 结果 '+ms(t.keyMs)+' · '+esc(playback[t.playback]||'尚未确认')+'</small>'+
     (t.machine?'<small>'+esc(t.model)+' '+esc(decisions[t.machine])+'</small>':'')+'</div>').join('')+
    '</td><td>'+(c.proof?link('trace/'+c.run,'原时间轴','wave','text'):'缺证')+'<small>'+ids(c.run)+'</small></td></tr>').join('')+
  '</tbody></table></div></details>'
}
export async function showArchive(ctx,action,id){
 const v=ctx.view,ticket=++ctx.intent,previous=modal.querySelector('#dlg-title')
 const stillHere=()=>ctx.alive()&&ticket===ctx.intent&&ctx.tab==='verify'&&ctx.view===v&&
  modal.querySelector('#dlg-title')===previous&&(!previous||modal.open)
 if(action==='saved'){
  const side=slot(ctx)
  const list=await api('inspections/snapshots?job='+encodeURIComponent(v.job.id))
  if(!stillHere()||slot(ctx)!==side)return
  const rows=list.filter(x=>x.slot===side)
  dialog('本批次的证据快照 · '+side+' 版','<div class="ix">'+(rows.map(x=>'<div class="spread"><div><b>'+esc(x.title)+'</b> · '+esc(x.slot)+
   ' 版<p>'+esc(new Date(x.created).toLocaleString('zh-CN'))+' · '+ids(x.id)+'</p></div>'+btn('archive:'+x.id,'查看','text','arrow')+'</div>').join('')||
    info('当前受检侧还没有已保存的证据快照。'))+'</div>','ix-dialog')
  modal.querySelectorAll('[data-ix^="archive:"]').forEach(b=>b.onclick=()=>busy(b,()=>showArchive(ctx,'open',b.dataset.ix.slice(8))))
  return
 }
 const scope={job:v.job.id,baseline:ctx.prior?.job.id||'',candidate:v.candidate,slot:slot(ctx)}
 const preview=action==='freeze'
 if(preview&&ctx.referenceNote)throw Error('请先核对比较基线')
 const snap=preview?await api('inspections/snapshot/preview',scope):await api('inspections/snapshot/'+encodeURIComponent(id))
 if(!stillHere()||slot(ctx)!==scope.slot)return
 if(snap.current?.slot!==scope.slot||snap.current?.job!==scope.job||
   preview&&(snap.baseline?.job||'')!==scope.baseline||snap.baseline&&snap.baseline.slot!==scope.slot)throw Error('快照与当前批次或受检侧不一致，请重新核对')
 dialog(preview?'核对本次证据范围':'保存时的验证依据','<div class="ix">'+info('本页只保留事实和判断版本，不修改验收状态。听点按录音绝对位置记录。')+
  render(snap.current,'本次')+(snap.baseline?render(snap.baseline,'基线'):'')+
  '<p>证据摘要 '+esc(snap.revision)+'</p>'+
  (preview?'<form id="ixSaveProof"><label>记录名称<input name="title" required maxlength="150" value="'+esc((v.job.title+' · '+scope.slot+' 版').slice(0,150))+'"></label>'+
   '<button class="primary" type="submit">保存证据快照</button></form>':'')+'</div>','ix-dialog')
 if(preview){
  const form=modal.querySelector('#ixSaveProof')
  form.onsubmit=e=>{
   e.preventDefault()
   busy(e.submitter,async()=>{
    const saved=await api('inspections/snapshot',{scope,revision:snap.revision,title:form.elements.title.value})
    if(ctx.alive()&&form.isConnected){toast('已保存本次记录');await showArchive(ctx,'open',saved.id)}
   })
  }
 }
}
