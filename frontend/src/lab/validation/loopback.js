import {app,api,busy,dialog,esc,go,link,modal,options,requestId,submitTask} from '../../ui.js'
import {holdoutNote} from '../../shared/holdout.js'

const choices=items=>Object.fromEntries(items.map(item=>[item.id,item.title||item.name+' · '+item.revision]))

// 独立对话框不覆盖当前新建评测草稿。提交与普通固定评测共用预检、签名、媒体锁及请求去重。
export function chooseLoopback(){
 const echoes=app.targets.filter(t=>t.enabled&&t.kind==='ECHO'&&!t.external&&Number(t.reserve)===0)
 const samples=app.samples.filter(s=>s.mode==='SINGLE'&&s.source==='USER'&&s.labelScope!=='ASR')
 if(!echoes.length||!samples.length){
  dialog('本机回环验证','<p>需要一个启用的零费用本机回声系统和一段可回放的单轮录音。</p><div class="buttons">'+
   (!echoes.length?link('targets','配置回声系统','target'):'')+(!samples.length?link('library/import','导入录音','upload'):'')+'</div>')
  return
 }
 dialog('本机回环验证',`<form id="trialLoop" class="trialForm">
   <p>用一通电话核对本机收发与解码。选择有权回放的单轮录音，可先导入合成提示音。回声不评价回答内容。</p>
   <label>录音<select required name="sample" autofocus><option value="">请选择一段录音</option>${options(choices(samples))}</select></label>
   <label>本机回声<select name="echo">${options(choices(echoes))}</select></label>
   <label>编码<select name="codec"><option value="PHONE">PCMU · 录音指定 PCMA 时跟随原设置</option><option value="PCMA">PCMA</option></select></label>
   <div class="buttons end">${link('library/import','导入录音','upload','text')}<button class="primary">预检本机回环</button></div>
 </form>`)
 const form=modal.querySelector('#trialLoop')
 form.onsubmit=event=>{
  event.preventDefault()
  const {sample,echo,codec}=Object.fromEntries(new FormData(form))
  const source=samples.find(s=>s.id===sample)
  const target=echoes.find(t=>t.id===echo)
  if(!source||!target||!['PHONE','PCMA'].includes(codec))return
  busy(event.submitter,async()=>{
   const input={title:'本机电话回环验证',mode:codec,targets:[target.id],samples:[source.id],repeats:1,basis:'',basisSlot:''}
   const plan=await api('preflight',input)
   if(!form.isConnected||!modal.open)return
   if(plan.external||Number(plan.estimate)!==0||plan.total!==1||plan.mode!==codec||
      plan.targets[0]!==target.id||plan.samples[0]!==source.id)throw new Error('计划不再是本机零费用回环，请重新选择')
   confirmLoopback(input,plan,source,target)
  })
 }
}

function confirmLoopback(input,plan,source,target){
 const ticket=requestId()
 dialog('确认本机回环',`<form id="confirmLoop" class="trialForm">
  <strong>${esc(source.title)}</strong><p>${esc(target.name)} · ${esc(target.revision)}　${input.mode==='PCMA'?'PCMA':'按录音设置使用 PCMU 或 PCMA'} · 1 通 · 预留 $0</p>
  <div class="hint">只在本机通过 SIP 和 RTP 收发。确认后会创建一条固定评测任务并保存录音与电话证据。</div>
  ${holdoutNote(plan.cohort,true)}
  <label class="inline"><input type="checkbox" required>已确认录音用途和本次回放范围</label>
  <div class="buttons end"><button type="button" data-back>重新选择</button><button class="primary">提交本机回环</button></div>
 </form>`)
 const form=modal.querySelector('#confirmLoop')
 form.querySelector('[data-back]').onclick=chooseLoopback
 form.onsubmit=event=>{
  event.preventDefault()
  const protect=new FormData(form).has('protectHoldout')
  busy(event.submitter,async()=>{
   const result=await submitTask('jobs',{input,signature:plan.signature,authorized:false,budget:0,requestId:ticket,
    ...(protect?{holdoutStamp:plan.cohort.stamp}:{})})
   if(!form.isConnected||!modal.open)return
   modal.close()
   go('report/'+result.jobId)
  })
 }
}
