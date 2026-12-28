import {app,api,esc,connectors,routes} from '../ui.js'
import {amount,independent,instructed,matrix,totals} from './scope.js'

const wireLabel=items=>Object.entries(items||{}).map(([k,n])=>(k==='unknown'?'未注明':k.toUpperCase())+' '+n+' 题').join(' · ')||'待核对'
const money=value=>amount(value)===null?'待核对':'$'+Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6})
const policy={fish:'Fish 提前起草',fish_end:'Fish 句末生成',native:'AmphionLive 独立',amphion:'ATD 并行',gated:'ATD 首声门控',
 gated_yield:'ATD 门控与让话',gated_resume:'ATD 续说保护与让话'}

function drawMatrix(host,samples,data){
 const {columns,rows}=matrix(samples,data)
 const covered=rows.filter(row=>row.total>0&&row.language!=='未注明')
 const unknown=rows.find(row=>row.language==='未注明')?.total||0
 const prompt=rows[0].total?'中文占 '+rows[0].total+' / '+samples.length+' 题。':
  (unknown?'所选用例没有明确标为中文的录音。':'所选用例未覆盖中文。')
 const cn=app.sets.find(s=>s.id==='cn8')
 const selected=cn?samples.filter(s=>cn.samples.includes(s.id)).length:0
 const hint=cn?'中文五套已选 '+selected+' / 8 题，独立于原有 8、16 和 120 题。':'中文五套单独选取，当前未提供中文八题快捷档。'
 host.innerHTML=`<details open class="cvMatrix"><summary>语言与场景覆盖　<small>${covered.length} 个已知语种 · ${samples.length} 题</small></summary>
  <div class="cvScroll"><table aria-label="已选录音的语言与场景"><thead><tr><th>语言</th>${columns.map(name=>'<th>'+name+'</th>').join('')}<th>合计</th></tr></thead>
   <tbody>${rows.map((row,i)=>`<tr><th scope="row">${esc(row.language)}</th>${row.counts.map((n,j)=>`<td><button type="button" data-row="${i}" data-col="${j}" tabindex="${i||j?-1:0}" aria-label="${esc(row.language)} · ${columns[j]} · ${n?n+' 题':'未覆盖'}" class="${n?'included':''}">${n||'—'}</button></td>`).join('')}<td>${row.total}</td></tr>`).join('')}</tbody>
  </table></div><p class="cvDetail small" role="status">方向键移动，回车或点击查看覆盖情况。${unknown?'另有 '+unknown+' 题语种未注明或来源不一致。':''}</p>
  <p class="cvNote">${prompt}${hint}</p>
  <p class="small">清单编码　${esc(wireLabel(data.recordedWires))}<br>按本次线路投递　${esc(wireLabel(data.deliveredWires))}</p></details>`
 const controls=[...host.querySelectorAll('[data-col]')]
 let active=controls[0]
 host.onfocusin=e=>{
  if(!e.target.matches('[data-col]'))return
  active.tabIndex=-1;active=e.target;active.tabIndex=0
 }
 host.onclick=e=>{
  const cell=e.target.closest('[data-col]')
  if(!cell)return
  const {row,col}=cell.dataset,item=rows[row],count=item.counts[col]
  host.querySelector('.cvDetail').textContent=item.language+' · '+columns[col]+'　'+(count?'已选 '+count+' 题，重复播放不增加覆盖。':
   '本次选题没有这一组合的明确记录。请在用例库补选，其他语言或场景的结果不能替代。')
 }
 host.onkeydown=e=>{
  const index=controls.indexOf(e.target)
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns.length,ArrowDown:columns.length}[e.key]
  if(index<0||!step)return
  e.preventDefault()
  if((e.key==='ArrowLeft'&&index%columns.length===0)||(e.key==='ArrowRight'&&(index+1)%columns.length===0))return
  controls[index+step]?.focus()
 }
}

function columns(plan,targets,data){
 const ref=plan.basis?app.targets.find(x=>x.id===data?.basisTarget):null
 return plan.basis?[ref,...targets]:targets
}

function modelName(target){
 if(target.kind==='ECHO')return '本机回声'
 if(!['CASCADE','LOCAL_ASR'].includes(target.kind))return '未单独登记'
 return target.config?target.config.model||'未登记':'需管理权限'
}

function instructionVersion(target,data){
 if(!instructed(target))return '不发送用例指令'
 if(!data)return '待核对'
 return data.instructions?data.instructions+' 种用例指令 · 无独立版本号':'无用例指令'
}

function continuationPolicy({kind,config}){
 if(kind!=='FISH'&&kind!=='CASCADE')return '未单独登记'
 if(!config)return '需管理权限'
 if(kind==='FISH')return policy[config.model]||'未登记'
 return config.semantic?'语义判停':'静音判停'
}

function versionRows(plan,list,data){
 const incoming=plan.mode==='INBOUND'
 const phone=plan.mode==='PHONE'||plan.mode==='PCMA'
 const line=target=>{
  if(!phone)return routes[plan.mode]
  return target.kind==='SIP'?'SIP 测试分机':'本机 SIP 回环'
 }
 const fields=[
  ['接入方式',t=>connectors[t.kind]],
  ['模型',modelName],
  ['提示版本',t=>instructionVersion(t,data)],
  ['续说策略',continuationPolicy],
  ['编码',()=>incoming?'以实际协商为准':wireLabel(data?.deliveredWires)],
  ['线路',line],
  ['自检复用',t=>t.kind==='FISH'?'运行后看上报':'不适用'],
  ['每通预留',t=>money(t.reserve)],
  ['独立输入',t=>incoming?'不适用':independent(data,[t])?.text||'待核对']
 ]
 return fields.map(([key,read])=>{
  const values=list.map(t=>t?read(t):'待核对')
  return {key,values,same:new Set(values).size===1}
 })
}

function showVersions(host,plan,targets,data){
 const list=columns(plan,targets,data)
 if(list.length===0){host.innerHTML='';return}
 const rows=versionRows(plan,list,data)
 const focus=host.contains(document.activeElement)?document.activeElement.tagName:null
 const open=host.querySelector('details')?.open??list.length>1
 const only=host.querySelector('input')?.checked&&list.length>1
 host.innerHTML=`<details class="cvVersions" ${open?'open':''}><summary>已选配置 · ${list.length} 路</summary>
  ${list.length>1?`<label class="inline"><input type="checkbox" ${only?'checked':''}>只看系统差异</label>`:''}
  <div class="cvScroll"><table aria-label="已选系统参数对照"><thead><tr><th>项目</th>${list.map((t,i)=>`<th>${String.fromCharCode(65+i)} · ${t?esc(t.name+' / '+t.revision):'原基线'}</th>`).join('')}</tr></thead>
   <tbody>${rows.map(({key,values,same})=>`<tr data-same="${same}"><th scope="row">${key}</th>${values.map(v=>'<td>'+esc(v)+'</td>').join('')}</tr>`).join('')}</tbody>
  </table></div><p class="small cvNoDiff" hidden>可见参数没有差异。未登记的字段不能确认相同。</p></details>`
 const toggle=host.querySelector('input')
 if(toggle){
  const filter=()=>{
   for(const row of host.querySelectorAll('[data-same=true]'))row.hidden=toggle.checked
   host.querySelector('.cvNoDiff').hidden=!toggle.checked||rows.some(r=>!r.same)
  }
  toggle.onchange=filter;filter()
 }
 if(focus)host.querySelector(focus)?.focus({preventScroll:true})
}

export function planFigures(plan,targets,data){
 const {fresh,reused,versions,perVersion,reserve,unknown,external}=totals(plan,targets,data)
 const incoming=plan.mode==='INBOUND'
 const unique=independent(data,columns(plan,targets,data))
 const cells=incoming?[]:[['选题',plan.samples.length+' 题'],['独立输入',(unique?.text||'待核对')+(unique?' 个':'')],
  [plan.selection?'原计划遍数':'重复',plan.repeats+' 遍'],['对照配置',versions+' 路'],['每版题次',perVersion??'待核对'],['引用原记录',reused??'待核对']]
 cells.push(['新发通数',fresh==null?'待核对':fresh+' 通'],['预留费用',money(reserve)])
 return `<dl class="cvFigures">${cells.map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
 ${!incoming&&unique&&unique.min<20?'<p class="cvNote">不足 20 个独立输入，仅作小样预警。增加遍数不会增加独立输入。</p>':''}
 ${!incoming&&unique&&unique.min!==unique.max?'<p class="small">不同系统是否接收指令会影响独立输入数，详见配置对照。</p>':''}
 ${unknown?'<p class="small">部分配置的预留金额需按实际执行明细核对。</p>':''}
 ${external?'<p class="small">实际价格未知 · '+external+' 通需按服务方结算，预留金额不等于实付。</p>':''}`
}

export function planCoverage(plan,samples,refresh){
 const host=document.querySelector('#planMatrix')
 const versions=document.querySelector('#planVersions')
 let data=null,shown,previous=[]
 const draw=(targets,facts)=>{
  // 改变遍数只影响计划小计，不改变参数对照表。
  if(data!==shown||targets.length!==previous.length||targets.some((t,i)=>previous[i]!==t)){
   showVersions(versions,plan,targets,data)
   previous=targets.slice();shown=data
  }
  return targets.length?planFigures(facts||plan,targets,data):''
 }
 const load=async()=>{
  if(!host||!samples.length||samples.length>400)return
  host.innerHTML='<p class="small" role="status">正在核对选题覆盖…</p>'
  try{
   const details=await api('plan/coverage',{samples:samples.map(s=>s.id),mode:plan.mode,basis:plan.basis,basisSlot:plan.basisSlot})
   if(!host.isConnected)return
   drawMatrix(host,samples,details)
   data=details;refresh()
  }catch{
   if(!host.isConnected)return
   host.innerHTML='<p class="cvNote">暂时无法核对覆盖和独立输入。<button type="button" class="text">重试</button></p>'
   host.querySelector('button').onclick=()=>{ready=load()}
  }
 }
 let ready=load()
 return {draw,get ready(){return ready},details:()=>data}
}
