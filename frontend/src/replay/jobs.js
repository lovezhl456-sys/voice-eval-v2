import {active,date,empty,esc,link,rows,state} from '../ui.js'
import {btn,buildText,count,digest,failure,get,head,listen,nice,notice,pager,path,queue,select,stats,status,to} from './ui.js'
import {modes,unfinished,verdicts,relations} from './labels.js'
import {runRows} from './scene.js'

function progress(page){
 const {job,counts,inputs,executions}=page
 const pending=(counts.WAITING||0)+(counts.RUNNING||0)
 return stats([['独立输入',inputs],['实际执行',executions,'计划 '+job.total+' 次'],['未结束',pending],['证据缺口',(counts.MISSING||0)+(counts.INCOMPARABLE||0)]])+
  '<div class="buttons mr-counts">'+Object.entries(counts).map(([k,n])=>status(k)+' × '+n).join('')+'</div>'
}
function tools(job,items){
 if(active(job.state))return job.state==='STOPPING'?'正在停止…':btn('stop','停止任务','secondary')
 const retry=items.some(x=>['NEW_FAILURE','PERSISTENT','FAILED'].includes(x.outcome))?btn('FAILED','只跑失败','primary'):''
 const check=items.some(x=>['MISSING','INCOMPARABLE'].includes(x.outcome))?btn('RECHECK','补查缺证与不可比'):''
 const resume=items.some(x=>unfinished.includes(x.outcome))?btn('RESUME','补跑中断或未测'):''
 return retry+check+resume+btn('ALL','整批重跑')
}
function itemRow(r){
 const linkTo=r.summary?to('run',r.baseline?'查看首差':'查看过程',r.id,'text',{left:r.baseline}):''
 const checks=(r.checks||[]).slice(0,2).map(c=>'帧 '+c.frame+' · '+esc(c.field)+' 预期 '+esc(c.expected)+'，实际 '+esc(c.actual)).join('；')
 const d=r.comparison
 const first=d&&[d.input,d.operation,d.state,d.write,d.pcm,d.result].filter(Boolean).sort((a,b)=>a.frame-b.frame)[0]
 return `<tr data-row-key="${r.id}"><td>${esc(nice(r))}<small>${to('scene',r.title+' v'+r.revision,r.scene,'text')}</small></td>
  <td>${r.protocol}<small>${digest(r.input)}</small></td><td>${status(r.outcome)}<small>${esc(r.note||r.summary?.gaps?.[0]||'')}</small></td>
  <td>${first?'帧 '+first.frame+' · '+esc(first.field):'—'}<small>${checks}</small></td>
  <td>${r.bytes?count(r.bytes)+' B':'—'}</td><td><div class="buttons">${linkTo}${r.previous?to('run','上次',r.previous,'text'):''}</div></td></tr>`
}
function rowsFor(items){
 return items.length?rows(['原投递','来源','状态','首差与断言','过程体积','操作'],items.map(itemRow).join('')):
  empty('没有符合条件的投递','可以查看本批全部状态。',btn('resetFilter','查看全部'))
}
export async function job(ctx){
 const {body,id,params}=ctx
 let current,timer,serial=0,filter=params.get('outcome')||''
 const valid=()=>ctx.live()&&current
 const renderTable=()=>{
  if(!valid())return
  body.querySelector('[data-rows]').innerHTML=rowsFor(current.rows.filter(row=>!filter||row.outcome===filter))
 }
 const update=async()=>{
  clearTimeout(timer)
  const token=++serial
  try{
   const data=await get('jobs/'+id)
   if(!ctx.live()||serial!==token)return
   const {job:j,rows:items}=data
   const focus=body.querySelector(':focus')?.dataset.mr
   const changed=!current||current.job.state!==j.state||JSON.stringify(current.counts)!==JSON.stringify(data.counts)
   current=data
   if(changed){
    body.innerHTML=`<section class="panel">
     ${head('任务 '+j.id.slice(0,8)+' · '+modes[j.mode],buildText(j.build)+' · '+date(j.created)+' · 每通最多 '+j.capacity+' 步',tools(j,items))}
     <div class="buttons">${state(j.state)}${j.suite?to('suite','冻结集合',j.suite,'text'):''}
     ${j.prior?to('job','原任务',j.prior,'text'):''}
     ${link('report/mr-'+j.id+'/all','查看原报告','wave','text')}</div>
     ${j.note?notice(j.note,'warn'):''}${progress(data)}</section>
     <section class="panel">${head('逐次结果','跳过项可以回看上次投递，领取后中断或取消计为一次执行，排队中取消与未测不计入。',
        select('显示状态','outcome',{'':'全部',...verdicts},filter))}
      <div data-rows></div></section>`
    const choose=body.querySelector('select')
    choose.onchange=()=>{
     filter=choose.value
     history.replaceState({...history.state},'','#'+path('job',id,{outcome:filter}))
     renderTable()
    }
    renderTable()
    if(focus)body.querySelector('[data-mr="'+focus+'"]')?.focus({preventScroll:true})
   }
   if(active(j.state))timer=setTimeout(update,650)
  }catch(error){
   if(!ctx.live()||serial!==token)return
   failure(ctx,error)
   body.innerHTML=empty('任务状态暂不可用','重新读取不会重复提交。',btn('read','重新读取','primary'))
   current=null
  }
 }
 ctx.dispose(()=>{clearTimeout(timer);serial++})
 listen(ctx,async action=>{
  if(action==='read'){await update();return}
  if(!valid())return
  const job=current.job
  if(action==='resetFilter'){const el=body.querySelector('select');el.value='';el.onchange();return}
  if(action==='stop'){++serial;clearTimeout(timer);try{await get('jobs/'+id+'/stop',{})}finally{if(ctx.live())await update()}return}
  if(['ALL','FAILED','RESUME','RECHECK'].includes(action))await queue(ctx,{mode:job.mode,prior:id,suite:job.suite,policy:action,capacity:job.capacity})
 })
 await update()
}
export async function render(ctx){
 if(ctx.page==='job')return job(ctx)
 const page=Math.max(0,Number(ctx.params.get('page'))||0)
 const runs=ctx.params.has('runs')
 if(ctx.params.has('pairs')){
  const list=await get('comparisons?page='+page)
  if(!ctx.live())return
  ctx.body.innerHTML='<section class="panel">'+head('保存的对照','按原证据指纹重开。',to('jobs','运行记录'))+
   (list.length?rows(['保存时间','参考侧证据','当前侧证据','对比','操作'],list.map(r=>
    '<tr data-row-key="'+r.id+'"><td>'+date(r.created)+'</td><td>'+digest(r.leftHash)+'</td><td>'+digest(r.rightHash)+'</td><td>'+
    esc(relations[r.result.relation])+' · '+r.result.frames.length+' 个差异帧</td><td>'+
    (r.valid?to('run','重开对照',r.right,'text',{left:r.left}):'证据已变更')+'</td></tr>').join('')):
    empty('暂无对照','打开一条运行记录，选择参考侧后保存。'))+pager(page,list.length===40,n=>path('jobs','',{pairs:1,page:n}))+'</section>'
  return
 }
 const items=await get((runs?'runs':'jobs')+'?page='+page)
 if(!ctx.live())return
 const list=()=>rows(['运行时间','运行模式','程序版本','计划','任务状态','操作'],items.map(j=>
  `<tr data-row-key="${j.id}"><td>${date(j.created)}<small>${j.id.slice(0,10)}</small></td>
   <td>${modes[j.mode]}<small>${j.suite?'集合回归':'合成场景'}</small></td><td>${esc(buildText(j.build))}</td><td>${j.total} 次</td>
   <td>${state(j.state)}</td><td><div class="buttons">${to('job','打开任务',j.id,'text')}
   ${link('report/mr-'+j.id+'/all','原报告',null,'text')}</div></td></tr>`).join(''))
 ctx.body.innerHTML='<section class="panel">'+head(runs?'按投递查看':'按任务查看','实验不写入正式评测记录。',
  (runs?to('jobs','按任务查看'):to('jobs','逐通查看','','secondary',{runs:1}))+to('jobs','已存对照','','secondary',{pairs:1}))+
  (items.length?runs?runRows(items):list():empty('暂时没有实验记录','可从空白创建场景，或编辑一个输入模板。',to('library','打开场景库')))+
  pager(page,items.length===40,n=>path('jobs','',{runs:runs?1:null,page:n}))+'</section>'
}
