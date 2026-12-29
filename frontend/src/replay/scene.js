import {date,empty,esc,rows} from '../ui.js'
import {btn,buildText,digest,get,head,listen,notice,num,pager,path,queue,select,stamp,status,to} from './ui.js'
import {planSummary,schedule} from './plan.js'
import {modes,protocols} from './labels.js'

export function runRows(items){
 return rows(['原投递','运行方式','程序版本','写轨 / 待播（点）','判定','定位'],items.map(r=>{
  const t=r.summary?.total
  return `<tr data-row-key="${r.id}"><td>${esc(stamp(r))}<small>${r.protocol} · 输入 ${digest(r.input)}</small></td>
  <td>${modes[r.mode]}</td><td>${esc(buildText(r.build))}</td><td>${t?t.written+' / '+t.pending:'未知'}</td>
  <td>${status(r.outcome)}</td><td>${r.summary?to('run','查看过程',r.id,'text'):to('job','查看任务',r.job,'text')}</td></tr>`
 }).join(''))
}
export async function render(ctx){
 const {id,body,params}=ctx
 const page=Math.max(0,Number(params.get('page'))||0)
 const [{entry:v,body:input},items]=await Promise.all([get('scenes/'+id),get('runs?scene='+id+'&page='+page)])
 const plan=await get('preview',input)
 if(!ctx.live())return
 const mode=plan.loopRestrictions.length?{VIRTUAL:modes.VIRTUAL}:modes
 const actions=(v.latest?to('edit','编辑新修订',id):'')+to('copy','创建变体',id)+btn('file:'+id,'下载合成场景')
 const lineage=(v.parent?to('scene','父修订',v.parent,'text'):'')+(v.origin?to('run','原投递',v.origin,'text'):'')
 body.innerHTML=`<section class="panel">${head(v.title+' · v'+v.revision,protocols[v.protocol]+' · '+date(v.created)+' · '+(v.origin?'来自本机实到次序':'合成输入'),actions)}
  <div class="buttons">${lineage}</div>
  ${v.origin?notice('将按原投递实际抵达的媒体帧、阶段和次序原样重放。原始时钟记录保留在原投递。'):''}
  ${planSummary(input,plan)}
  <form class="mr-filters">${select('运行模式','mode',mode,'VIRTUAL')}${num('重复次数','repeats',1,48,1)}
  <details><summary>记录上限</summary>${num('最多步骤','capacity',ctx.info.capacity,ctx.info.capacity,1)}</details>
  <button type="button" data-mr="start" class="primary">运行此修订</button>${to('freeze','加入回归集合','','secondary',{scene:id})}</form>
  <p data-target class="mr-foot"></p>
  ${schedule(plan)}</section><section class="panel">${head('该修订的运行记录','保留每一列和每一遍。')}
  ${items.length?runRows(items):empty('尚未运行','指定运行方式后，可查看队列和写轨次序。')}
  ${pager(page,items.length===40,n=>path('scene',id,{page:n}))}</section>`
 const form=body.querySelector('form')
 function update(){
  const seconds=plan.maxFrames*Number(form.elements.repeats.value)*.02
  body.querySelector('[data-target]').textContent=(form.elements.mode.value==='VIRTUAL'?'离线执行，无网络和等待。':'只连接本机随机回环端口，实际送帧。')+
   '最长媒体范围 '+Number(seconds.toFixed(2))+' 秒 · '+ctx.info.build.version+' · '+ctx.info.build.digest.slice(0,12)
 }
 update()
 form.oninput=update
 form.onsubmit=e=>{e.preventDefault();form.querySelector('[data-mr=start]').click()}
 listen(ctx,async action=>{
  if(action==='start'&&form.reportValidity())await queue(ctx,{scenes:[id],mode:form.elements.mode.value,
   capacity:Number(form.elements.capacity.value),repeats:Number(form.elements.repeats.value)})
 })
}
