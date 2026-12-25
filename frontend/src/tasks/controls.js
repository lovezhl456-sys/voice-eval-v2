import {actions,app,button,dialog,api,modal,busy,$,go,esc,toast,routes,active} from '../ui.js'

function refresh(){
 modal.close()
 go(location.hash.slice(1)||'home')
}

export function controls(job){
 const id=job.id,paused=job.status==='PAUSED'
 if(job.status==='STOPPING'||(!active(job.status)&&!paused))return ''
 const key=(job.experiment?'lab-':'job-')+id
 const fixed=job.scope==='FIXED'
 const finished=Number(job.done??job.finished??0)
 const canPause=fixed&&(job.status==='QUEUED'||(job.status==='RUNNING'&&job.total-finished>1))
 return (paused?button('resumeTask:'+id,'继续执行','play','secondary'):
  canPause?button('pauseTask:'+id,'暂停',null,'text'):'')+button('stopTask:'+key,'停止',null,'text danger')
}

actions.stopTask=key=>{
 const lab=key.startsWith('lab-'),id=key.slice(4)
 dialog('停止任务','<p>停止后保留已有结果，剩余计划将被取消。已经发出的请求仍可能产生费用。</p><div class="buttons end">'+button('close','取消')+'<button id="confirmStop" class="danger">确认停止</button></div>')
 $('#confirmStop').onclick=e=>busy(e.target,async()=>{
  await api(lab?'lab/jobs/'+id+'/stop':'jobs/'+id+'/cancel',{})
  refresh()
 })
}
actions.pauseTask=async id=>{
 const rev=app.revision
 const result=await api('jobs/'+id+'/pause',{})
 if(rev!==app.revision)return
 toast(result.status==='PAUSED'?'已暂停，保留剩余计划':'当前一通结束后暂停，剩余通话不会发出')
 refresh()
}
actions.resumeTask=async id=>{
 const rev=app.revision
 const data=await api('jobs/'+id+'/remaining',{})
 if(rev!==app.revision)return
 dialog('核对剩余通话',`<form id="resumeTask">
  <h3>${esc(data.title)}</h3><p>${routes[data.mode]} · 原计划 ${data.total} 通</p>
  <div class="hint"><b>仅继续 ${data.remaining} 通</b> · 剩余最高预留 USD ${data.estimate}<p>保留已完成的结果，失败项不会自动重试。继续后重新排队，不增加原授权上限。</p></div>
  ${(data.disclosure||[]).map(text=>'<p>'+esc(text)+'</p>').join('')}
  ${data.external?'<label class="inline"><input type="checkbox" name="authorized" required>确认剩余录音的发送范围及费用</label>':''}
  <div class="buttons end">${button('close','保持暂停')}<button class="primary">确认继续</button></div></form>`)
 $('#resumeTask').onsubmit=e=>{
  e.preventDefault()
  const authorized=new FormData(e.target).has('authorized')
  busy(e.submitter,async()=>{
   await api('jobs/'+id+'/resume',{revision:data.revision,authorized})
   refresh();toast('已恢复排队 · 仅执行剩余通话')
  })
 }
}
