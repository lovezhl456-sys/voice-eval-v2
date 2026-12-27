import {api,busy,dialog,modal,esc,toast} from '../../ui.js'
import {activity,groups} from './data.js'
import {info,option,dollars,ids} from './format.js'

const states={NEW:'新任务',QUEUED:'已入队',RUNNING:'执行中',DONE:'已完成',INTERRUPTED:'中断',FAILED:'失败',PAUSED:'已暂停'}
const key=c=>'第 '+c.n+' 题 · '+c.side+' · 第 '+c.item.row.round+' 遍'
const fresh=e=>['NEW','FAILED','PAUSED','INTERRUPTED'].includes(e.state)

export function startDialog(ctx,step){
 const model=step==='JUDGE',v=ctx.view
 const list=v.calls.filter(c=>c.done&&c.state?.eligible&&(!model||c.current&&c.turns.some(t=>t.needsAnswer)))
 if(!list.length){
  toast(model?'还没有已完成本机定位且需要应答的通话。请先做本机分析。':'本批暂无可处理的已完成双轨')
  return
 }
 const heading=model?'预览 Astra 复核':'本机分析录音'
 const intro=model?'模型只能看到当前轮次及此前最多四轮的用户、助手转写和截尾标记。音频、题名、标准答案与人工结论留在本机。预览阶段不会发出转写。':
  '只读取本机已存双轨，核对声道、逐词定位和要点。不会重新发起通话，不调用云端模型。'
 const form='<div class="ix"><p>'+esc(intro)+'</p><div class="ix-fields"><label>选择版本<select id="ixPickSide">'+option('','全部版本','')+
   v.sides.map(a=>option(a[0].side,a[0].side+' 版','')).join('')+'</select></label><label>题型<select id="ixPickGroup">'+option('','全部题型','')+
   [...new Set(list.map(c=>c.item.group))].map(g=>option(g,groups[g],'')).join('')+'</select></label></div>'+
   '<div class="ix-under"><button id="ixPickAll">全选筛选结果</button><button id="ixPickNone">清空</button><b id="ixSelected"></b></div>'+
   '<div id="ixSelections" class="ix-checks">'+list.map((c,i)=>{
     const checked=i<240&&(!model?!c.current:!c.turns.some(t=>t.h)&&!c.turns.filter(t=>t.needsAnswer).every(t=>t.m))
     return '<label><input type="checkbox" value="'+i+'" '+(checked?'checked':'')+'>'+esc(key(c))+
      (model&&c.turns.some(t=>t.h)?'　已有人工意见':!model&&c.current?'　已定位':'')+'</label>'
    }).join('')+'</div><div class="ix-under"><button id="ixPreview" class="primary">预览所选范围</button><small>一次最多 240 通'+(model?'，新增复核最多 120 轮':'')+'。已完成的同版结果会复用。</small></div></div>'
 dialog(heading,form,'ix-dialog ix-queue')
 const $=s=>modal.querySelector('#'+s),checks=[...$('ixSelections').querySelectorAll('input')]
 const visible=()=>checks.filter(x=>!x.parentElement.hidden),selected=()=>visible().filter(x=>x.checked).map(x=>list[+x.value])
 const refresh=()=>{
  const side=$('ixPickSide').value,group=$('ixPickGroup').value
  checks.forEach((el,i)=>el.parentElement.hidden=!!(side&&list[i].side!==side||group&&list[i].item.group!==group))
  const n=selected().length
  $('ixSelected').textContent='已选 '+n+' / '+visible().length+' 通'
  $('ixPreview').disabled=!n||n>240
 }
 $('ixPickGroup').onchange=$('ixPickSide').onchange=$('ixSelections').onchange=refresh
 $('ixPickAll').onclick=()=>{visible().forEach(x=>x.checked=true);refresh()}
 $('ixPickNone').onclick=()=>{visible().forEach(x=>x.checked=false);refresh()}
 refresh()
 $('ixPreview').onclick=e=>busy(e.currentTarget,async()=>{
  const cells=selected(),byId=new Map(cells.map(c=>[c.run.id,c]))
  const selection={runs:[...byId.keys()],step},el=$('ixSelections')
  const p=await api('inspections/preview',selection)
  if(!ctx.alive()||!modal.open||!el.isConnected)return
  const rows=p.entries.map(r=>'<li>'+esc(key(byId.get(r.run)))+(r.turn?' · 第 '+r.turn+' 轮':'')+'　'+esc(states[r.state]||r.state)+
    (fresh(r)?' · 待处理':'')+'</li>').join('')
  const subtitle='所选 '+byId.size+' 通 · 本次处理 '+p.fresh+(model?' 轮':' 通')+' · 复用或排队 '+(p.entries.length-p.fresh)+' 项 · 跳过 '+p.skipped+' 项'
  const consent=model?'<p>单次所选新增复核的保守费用上限为 <b>'+dollars(p.maxNanoUsd)+'</b>。网关按北京时间自然日执行语音评测与 9989 合计 $50 限额。未获额度时停止相应请求，重试可能产生新费用。</p>'+
    '<label class="ix-consent"><input id="ixConsent" type="checkbox">我确认仅向 '+esc(p.model)+' 发送本次清单中待处理的实播转写及必要上文，接受上述费用。</label>':''
  dialog(heading,'<div class="ix"><h3>'+esc(subtitle)+'</h3><p>'+esc(p.model)+' · 识别版本 '+ids(p.reader)+(model?' · 裁判版本 '+ids(p.judge):'')+'</p>'+
    '<ol class="ix-items">'+rows+'</ol>'+(p.fresh?consent:info('没有需要新增的任务。可返回查看已完成结果或检查证据。'))+
    '<div class="ix-under"><button id="ixAgain">重选</button>'+(p.fresh?'<button class="primary" id="ixSubmit" '+(model?'disabled':'')+'>'+(model?'确认发送并复核':'开始本机分析')+'</button>':'')+'</div></div>','ix-dialog ix-queue')
  $('ixAgain').onclick=()=>startDialog(ctx,step)
  if(!p.fresh)return
  const confirm=$('ixSubmit'),approval=$('ixConsent')
  if(approval)approval.onchange=()=>confirm.disabled=!approval.checked
  confirm.onclick=()=>busy(confirm,async()=>{
   const confirmText=!!approval?.checked
   if(model&&!confirmText)throw Error('请核对清单并确认')
   if(approval)approval.disabled=true
   $('ixAgain').disabled=true
   try{
    await api('inspections/start',{selection,signature:p.signature,confirmText})
    if(confirm.isConnected)modal.close()
    toast('已加入工作台后台队列，可离开当前页')
    await ctx.update(cells)
   }finally{if(approval)approval.disabled=false;if(confirm.isConnected)$('ixAgain').disabled=false}
  })
 })
}

export async function pauseTasks(ctx){
 const calls=ctx.view.calls.filter(c=>activity(c).length)
 const all=new Map(calls.flatMap(activity).map(t=>[t.id,{id:t.id,version:t.version}]))
 if(!all.size)return
 if(!confirm('暂停正在排队或处理的 '+all.size+' 项分析？已发出的请求仍可能计费。已完成结果会保留。'))return
 const pending=[...all.values()]
 let n=0
 try{while(pending.length)n+=await api('inspections/pause',pending.splice(0,480))}
 finally{await ctx.update(calls)}
 toast('已暂停 '+n+' 项，其余状态可能已变化')
}
