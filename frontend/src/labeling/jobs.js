import {app,$,api,requestId,dialog,busy,modal,button,esc,chip,toast,date,state} from '../ui.js'
import {reviewBy} from '../shared/label-rules.js'

export const splits={evaluation:'评测',dev:'开发',holdout:'留出',train:'训练'}
export const intents={turn:'实质话轮',backchannel:'短附和',noise:'噪声',unknown:'待定'}
export const tails={complete:'完整结束',hold:'仍在继续',none:'无句尾',unknown:'待定'}
export const moves={REPLY:'接话',WAIT:'继续听',CONTINUE:'继续播报',STOP:'停止播报'}
export const status={pending:'待审核',listened:'已听待核',deferred:'待商议',worded:'机器对词',auto:'机器建议',approved:'完整通过',timing:'时序已确认',transcribed:'转写已确认',excluded:'已排除'}
export function provenance(v){
 if(!v)return '新增片段'
 if(v.machine)return '机器建议'
 if(v.origin==='boundary')return '边界调整'
 if(Object.hasOwn(reviewBy,v.reviewBy))return reviewBy[v.reviewBy]
 return v.origin==='revision'||v.origin==='human'?'已修订 · 来源未登记':'历史记录'
}
export const finished=v=>['timing','approved','transcribed','excluded'].includes(v.status)
export const working=t=>t&&['QUEUED','RUNNING'].includes(t.state)
export const ms=n=>(n/1000).toFixed(2)+' s'
export const taskName=t=>t.engine==='local'?'本机预标':'基础分段'
export const feedback=t=>t?`<div class="labelTaskState">${state(t.state)} <span>${t.total?t.done+' / '+t.total+' 段':taskName(t)}</span></div>`:'<span class="small">—</span>'
export const engineChoices=(available,manual=false)=>`<label>处理方式<select name="engine">
 <option value="local" ${available?'':'disabled'}>本机预标${available?' · 转写、定位与句尾':' · 语音引擎未连接'}</option>
 <option value="basic" ${available?'':'selected'}>基础分段 · 仅按声音能量</option>
 ${manual?'<option value="manual">手工标注 · 从空白开始</option>':''}
 </select></label>`
export function description(engine){
 return engine==='manual'?'只建空记录，随时可补做预标。':engine==='local'?'本机离线处理。原声不外发，模型只给建议，确认后才可转用例。':'基础分段只找有声音的位置，不生成转写、字词时间或句尾判断。'
}

export async function enqueue(records,engine,id=requestId()){
 const packet={requestId:id,engine,entries:records.map(({id,version})=>({id,version}))}
 try{return await api('labels/prelabel',packet)}
 catch(e){
  if(!e.offline)throw e
  return api('labels/prelabel',packet)
 }
}
export function confirmBatch(records,available,after){
 if(!records.length)throw new Error('请勾选要预标的录音')
 if(records.length>200)throw new Error('每次最多预标 200 份，请在列表中分批勾选')
 const request=requestId()
 dialog('开始预标',`<form id="confirmPrelabel"><p>共 ${records.length} 份录音。空记录会填入待审核版本，已有结果只做对照，不覆盖人工修订。</p>
 ${engineChoices(available)}<p class="small" id="engineHelp"></p><div class="buttons end"><button class="primary">确认开始</button></div></form>`)
 const f=$('#confirmPrelabel')
 f.elements.engine.onchange=()=>$('#engineHelp').textContent=description(f.elements.engine.value)
 f.elements.engine.onchange()
 f.onsubmit=e=>{
  e.preventDefault()
  busy(e.submitter,async()=>{
   await enqueue(records,f.elements.engine.value,request)
   if(!f.isConnected)return
   modal.close();toast('预标任务已提交');after()
  })
 }
}

// 只更新任务条。后台完成时若当前表单有修改，等待人主动加载，避免抢焦点和丢稿。
export function watch(record,history,available,rev,view){
 const host=$('#predictionBar')

 const draw=()=>{
  const t=history.find(working)||history[0]
  const canRun=!view.old&&!history.some(working)
  const note=t?.state==='COMPLETED'&&t.outputVersion&&t.outputVersion<=record.version?
   '预标生成 v'+t.outputVersion+' · 当前 '+record.items.filter(finished).length+' 段已处理':t?.notice
  host.innerHTML=`<div class="spread">
  <div class="labelJobInfo">${t?feedback(t):chip(available?'本机引擎已连接':'仅基础分段',available?'green':'amber')}
  <span class="small" role="status">${esc(note||'可先生成建议，再逐项核对')}</span></div>
  <div class="buttons">
  ${t&&t.outputVersion>record.version&&!view.old?button('loadCandidate','查看新版本','arrow','primary'):''}
  ${working(t)?button('pauseLabels','暂停'):''}
  ${t?.done&&(!t.outputVersion||t.outputVersion<record.version)&&!working(t)?button('checkDifferences','检查差异','ear','text'):''}
  ${canRun?button('runLabels',t?'重新预标':'开始预标','wave',t?'secondary':'primary'):''}
  ${history.length?button('labelHistory','预标记录 · '+history.length):''}
  </div></div>`
  const on=(k,cb)=>{const b=host.querySelector('[data-act="'+k+'"]');if(b)b.onclick=()=>busy(b,cb)}
  on('loadCandidate',view.reload)
  on('checkDifferences',()=>view.inspect(t))
  on('runLabels',()=>confirmBatch([record],available,view.reload))
  on('pauseLabels',()=>control(t,'pause'))
  on('labelHistory',showHistory)
 }
 const control=async(t,operation)=>{
  await api('labels/'+record.id+'/prelabel/'+t.id,{operation})
  if(rev!==app.revision)return
  if(modal.open)modal.close()
  await refresh()
 }
 const showHistory=()=>{
  dialog('预标记录',`<div class="labelJobs">${history.map((task,i)=>`<section>
    <div class="spread"><b>${taskName(task)} · 来源 v${task.baseVersion}</b>${feedback(task)}</div>
    <p>${esc(date(task.created))} · ${esc(task.notice)}</p>
    <p class="small">${esc(task.algorithm)} ${esc(task.fingerprint?.slice(0,12))}</p>
    <div class="buttons">
     ${task.done?button('inspect:'+i,'对照建议','ear'):''}
     ${!view.old&&['PAUSED','FAILED','INTERRUPTED'].includes(task.state)&&!history.some(working)?button('continue:'+i,'继续原任务','play'):''}
    </div></section>`).join('')}</div>`,'listen')
  for(const el of modal.querySelectorAll('.labelJobs [data-act]'))el.onclick=()=>{
   const [cmd,i]=el.dataset.act.split(':')
   busy(el,()=>cmd==='continue'?control(history[i],'resume'):view.inspect(history[i]))
  }
 }
 let timer
 async function refresh(){
  if(app.revision!==rev)return
  try{
   const result=await api('labels/'+record.id+'/prelabel')
   if(app.revision!==rev)return
   history=result
   const current=history[0]
   if(!view.old&&current?.outputVersion>record.version&&!view.dirty()&&!modal.open){
    view.reload();return
   }
   draw()
  }catch(e){if(app.revision===rev)host.querySelector('[role=status]').textContent='进度读取失败，正在重试'}
  poll()
 }
 function poll(){
  clearTimeout(timer)
  if(history.some(working))timer=setTimeout(refresh,1200)
 }
 draw();poll()
}
