import {app,main,$,esc,options,title,actions,button,chip,empty,link,api,busy,dialog,modal,requestId,go,toast} from '../ui.js'
import {prepareMicrophone,bindMicrophone,detach} from './monitor.js'
import {scenes} from './scenarios.js'

const types={DUPLEX:'双 AI 对练',MIC:'实时对话',JUDGE:'录音裁判'}
const choose=(label,key,items,selected,required=true)=>`<label>${label}<select name="${key}" ${required?'required':''}>${options(items,selected)}</select></label>`
const area=(label,key,val='',required=false,max=1500)=>`<label>${label}<textarea rows="3" name="${key}" maxlength="${max}" ${required?'required':''}>${esc(val)}</textarea></label>`
const labels=items=>Object.fromEntries(items.map(t=>[t.id,t.name+' · '+t.revision]))
export async function experiment(kind,id,rev){
 if(!app.admin){main.innerHTML=empty('实验需要管理权限','先验证当前实例的管理权限。',button('unlock','管理授权'));return}
 const data=await api('lab')
 const copy=id?.startsWith('again-')?(await api('lab/jobs/'+id.slice(6))).plan.input:{}
 if(rev!==app.revision)return
 const roles=k=>labels(data.roles.filter(r=>r.enabled&&r.kind===k))
 const systems=labels(app.targets.filter(x=>x.enabled&&x.modes.includes('LIVE')))
 const openers=Object.fromEntries(app.samples.filter(s=>s.source==='USER'&&s.mode==='SINGLE').map(s=>[s.id,s.title]))
 const duplex=kind==='DUPLEX',judge=kind==='JUDGE'
 const scenario=scenes[0]
 const source=copy.source||(id?decodeURIComponent(id):'')
 const known=Object.fromEntries(data.jobs.filter(x=>x.status==='COMPLETED'&&x.kind!=='JUDGE').map(x=>[x.id,x.title]))
 const titleOf=copy.title||(duplex?scenario.name:types[kind])
 main.innerHTML=title(types[kind],judge?'只发送你确认的录音区间。可对同一通录音使用不同裁判。':duplex?'固定开场后，客户与助手通过声音双向交流。每通独立归档。':'授权后采集浏览器麦克风。使用耳机，避免回声被重复识别。',link('models','模型中心','gear')+link('study','实验记录','jobs'))+
 `<form id="experiment"><div class="labGrid"><section class="panel pad"><h2>材料与目标</h2>
 ${duplex?choose('场景模板','scenario',{'custom':'自行编写',...Object.fromEntries(scenes.map((s,i)=>[String(i),s.name+' · v'+s.version]))},id?'custom':'0'):''}
 <label>任务名称<input required name="title" maxlength="140" value="${esc(titleOf)}"></label>
 ${judge?`<label>录音来源（完成的任务）<input id="source" name="source" list="allRecordings" value="${esc(source)}" required placeholder="选择实验或从通话记录进入">
 <datalist id="allRecordings">${Object.entries(known).map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('')}</datalist></label>
 <div class="buttons">${link('calls','选择固定评测录音','ear')+link('archive','历史通话','archive')}</div>
 <div class="labGrid"><label>开始毫秒<input name="fromMs" type="number" min="0" required value="${copy.fromMs||0}"></label>
 <label>结束毫秒（0 到结尾）<input name="toMs" type="number" min="0" required value="${copy.toMs||0}"></label></div>
 <p>单次最长 180 秒。保留区间摘要，裁判不读取原分数。缺失、静音或越界会在发送前提示。</p>`:
 `${duplex?choose('客户开场录音（本人单轮用例）','opener',{'':'选择录音',...openers},copy.opener)+link('library/import','导入开场录音','upload','text')+
 choose('客户语音系统','customer',{'':'选择客户',...systems},copy.customer)+choose('客户策略','policy',{'':'按角色提示对话',...roles('POLICY')},copy.policy,false):''}
 ${choose('被测助手','assistant',{'':'选择语音系统',...systems},copy.assistant)}
 ${link('targets','接入语音系统','target','text')}
 <label>最长通话秒数<input required type="number" min="2" max="180" name="seconds" value="${copy.seconds||60}"></label>`}
 </section><section class="panel pad"><h2>${judge?'独立评审':'角色与说明'}</h2>
 ${judge?choose('录音裁判','judge',{'':'本地声学检查（不评语义）',...roles('JUDGE')},copy.judge,false)+
 area('听评标准','rubric',copy.rubric||'根据实际播音判断是否回应了客户诉求，复核插话与过早打断，给出原声时间依据。',true,1600):
 (duplex?area('客户私有目标，仅客户与策略可见','goal',copy.goal||scenario.customer,true):'')+
 area('被测助手公开指令','instruction',copy.instruction??(duplex?scenario.assistant:''))+
 (duplex?area('本次目标（记录在场景中，供后续复判）','rubric',copy.rubric||scenario.target)+
 `<label>模拟确认条件（选填）<input name="ledger" maxlength="160" value="${esc(copy.ledger)}" placeholder="助手回答含指定词时记录命中"></label>
 <p>仅记录回答命中，不操作真实订单。动态意图更新需要内置级联客户。</p>`:'<p>任务开始后才申请麦克风，排队期间不采集。退出本页面时停止采集，浏览器会话不会自动重连。</p>')}
 <div class="buttons end gap"><button class="primary">预检并确认</button></div>
 </section></div></form>`
 const form=$('#experiment')
 if(duplex)form.elements.scenario.onchange=e=>{
  const s=scenes[+e.target.value]
  if(!s)return
  Object.assign(form.elements.title,{value:s.name})
  form.elements.goal.value=s.customer;form.elements.instruction.value=s.assistant;form.elements.rubric.value=s.target
 }
 form.onsubmit=e=>{
  e.preventDefault()
  const v=Object.fromEntries(new FormData(form));delete v.scenario
  const input={...v,kind,seconds:+v.seconds||0,fromMs:+v.fromMs||0,toMs:+v.toMs||0}
  busy(e.submitter,()=>confirm(input))
 }
}
async function confirm(input){
 const plan=await api('lab/preview',input),request=requestId()
 dialog('确认实验范围',`<form id="approveExperiment"><h3>${esc(plan.input.title)}</h3>
 ${plan.disclosure.map(t=>`<p class="gap">${esc(t)}</p>`).join('')}
 ${plan.external?`<label>费用预留 USD<input name="budget" required min="${plan.estimate}" max="10000" step=".000001" type="number" value="${plan.estimate}"></label>
 <label class="inline"><input type="checkbox" name="authorized" required>已确认材料范围、测试环境和预算</label>`:'<p class="hint">全部在本机处理</p>'}
 <div class="buttons end"><button class="primary">${input.kind==='MIC'?'连接麦克风并提交':'提交到后端'}</button></div></form>`)
 $('#approveExperiment').onsubmit=e=>{
  e.preventDefault();const f=new FormData(e.target)
  busy(e.submitter,async()=>{
   try{
    if(input.kind==='MIC')await prepareMicrophone()
    const ticket=await api('lab/jobs',{input,signature:plan.signature,requestId:request,authorized:f.has('authorized'),budget:Number(f.get('budget')||0)})
    if(input.kind==='MIC')bindMicrophone(ticket.id)
    modal.close();go('study/'+ticket.id)
   }catch(err){detach();throw err}
  })
 }
}
