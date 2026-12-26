import {app,main,$,esc,options,title,actions,button,chip,empty,link,api,active,state,go,date,rows,fail,requestId} from '../ui.js'
import {monitorBox,attach} from './monitor.js'
import {waveform,bindWave} from '../shared/sound.js'
import {download} from '../shared/export.js'

const types={DUPLEX:'双 AI 对练',MIC:'实时对话',JUDGE:'录音裁判'}
const route={DUPLEX:'duplex',MIC:'live',JUDGE:'hear'}
let filter='',jobs=[]
function actor(id){
 const t=app.targets.find(x=>x.id===id)
 return t?t.name+' · '+t.revision:'—'
}
function intervention(r){
 const labels=[]
 if(String(r.assisted)==='true')labels.push(r.endedByUser==null?'人工操作（旧记录）':'修改意图')
 if(String(r.mutedByUser)==='true')labels.push('手动静音')
 if(String(r.endedByUser)==='true')labels.push('手动结束')
 return labels.join(' · ')
}
function group(items){
 const table=new Map()
 for(const r of items.filter(x=>x.status==='COMPLETED')){
  const key=r.kind==='JUDGE'?JSON.stringify([r.digest,r.rubric]):JSON.stringify([r.kind,r.scenario,r.opener,r.customer,r.target,intervention(r)])
  if(!table.has(key))table.set(key,[])
  table.get(key).push(r)
 }
 return Array.from(table.values()).filter(g=>g.length>1).map(g=>{
  const first=g[0],judge=first.kind==='JUDGE'
  return `<details class="gap"><summary>${judge?'同音复判 · '+esc(first.digest?.slice(0,12)):esc(actor(first.target))+' · '+(intervention(first)||'自主对话')} · ${g.length} 次</summary>
  ${g.map(r=>`<div class="spread">${link('study/'+r.id,r.title)}<span>${esc(judge?(r.decision||'')+' · '+(r.score??'未评分'):r.duration+' ms')}</span></div>`).join('')}</details>`
 }).join('')
}
export async function study(id,rev){
 if(!app.admin){main.innerHTML=empty('实验记录需要管理权限','请先解锁当前实例。',button('unlock','管理授权'));return}
 if(id)return details(id,rev)
 const data=await api('lab')
 if(rev!==app.revision)return
 jobs=data.jobs
 const filtered=jobs.filter(r=>!filter||r.kind===filter),groups=group(filtered)
 main.innerHTML=title('对练与裁判报告','自主对话、人工干预与固定回放分开记录。只有相同原声、区间和量尺进入同音复判。',link('duplex','新建对练','add','primary')+link('hear','评审录音','ear'))+
 `<div class="tabs">${Object.entries({'':'全部',...types}).map(([k,v])=>button('studyType:'+k,v,null,k===filter?'selected':'ghost')).join('')}</div>
 ${groups?`<section class="panel pad"><h2>重复实验与复判差异</h2>${groups}</section>`:''}
 <section class="panel"><div class="panelHead"><h2>实验记录 · ${filtered.length}</h2>${button('studyExport','脱敏导出')}</div>
 ${filtered.length?rows(['任务','类型','系统或结论','状态','时间',''],filtered.map(j=>`<tr><td class="name">${esc(j.title)}</td><td>${types[j.kind]}</td>
 <td>${esc(j.kind==='JUDGE'?j.decision||'待判':actor(j.target))}${intervention(j)?chip(intervention(j),'amber'):''}</td><td>${state(j.status)}</td>
 <td>${date(j.created)}</td><td>${link('study/'+j.id,active(j.status)?'查看进度':'查看报告','arrow','text')}</td></tr>`).join(''),'labTable'):empty('暂无实验记录','接入语音系统后可创建独立会话或复判。',link('models','模型中心'))}</section>`
 if(filtered.some(j=>active(j.status)))setTimeout(()=>{if(rev===app.revision)go('study')},3500)
}
actions.studyType=k=>{filter=k;go('study')}
actions.studyExport=()=>download('实验汇总',[['序号','类型','状态','时长 ms','人工干预','结论','得分'],...jobs.filter(j=>!filter||j.kind===filter).map((j,i)=>[i+1,j.kind,j.status,j.duration,intervention(j)||'无',j.decision,j.score])],true)
async function details(id,rev){
 const j=await api('lab/jobs/'+id)
 if(rev!==app.revision)return
 const p=j.plan.input,d=j.result||{},judge=j.kind==='JUDGE'
 main.innerHTML=title(j.title,types[j.kind]+' · '+(active(j.status)?'后台执行':j.notice||'独立实验记录'),link('study','实验记录','back')+
 (j.kind==='DUPLEX'&&!active(j.status)?link('validation/fulfillment/'+j.id,'履约核验','check'):'')+
 (active(j.status)?'':link(route[j.kind]+'/again-'+j.id,judge?'同音再评':'复用场景','repeat','primary')))
 if(active(j.status)){
  main.insertAdjacentHTML('beforeend',monitorBox(j.kind));attach(id,j.kind,rev);return
 }
 const events=[...(d.events||[]),...(d.customer||[]).map(t=>({...t,side:'客户'})),...(d.assistant||[]).map(t=>({...t,side:'助手'}))].sort((a,b)=>a.ms-b.ms)
 main.insertAdjacentHTML('beforeend',`<section class="panel pad">
 <div class="spread">${state(j.status)}${!judge&&j.mixed?link('hear/'+j.id,'交给独立裁判','ear'):''}</div>
 <p>${esc(j.notice)}</p>
 ${j.mixed?waveform([{id:j.mixed,name:'合听'},{id:j.caller,name:'客户'},{id:j.assistant,name:'助手'}]):''}
 ${d.digest?`<h2>${esc(d.decision)} · ${d.score??'未给分'}</h2><p>裁判 ${esc(d.judge||'本机检测')} · 置信度 ${d.confidence??'—'} · 授权区间 ${d.start}–${d.end} ms</p>
 <p>声音指纹 ${esc(d.digest.slice(0,20))} · 客户发声 ${d.callerMs} ms · 助手发声 ${d.answerMs} ms</p>
 <div class="stack">${d.evidence.map(e=>`<button data-position="${e.atMs}">${e.atMs} ms　${esc(e.text)}</button>`).join('')}</div>`:
 !judge&&j.mixed?`<p>${d.duration} ms · 最大调度迟到 ${d.lag} ms · ${intervention(d)||'无人工干预'} · ${d.answered?'助手有声':'未检测到助手发声'}</p>
 <p>模拟记录 ${d.ledger?.length||0} 项，仅表示文字条件命中，不能证明已提交或已告知。</p>
 ${rows(['时刻','一侧','事件','依据'],events.map(e=>`<tr><td><button data-position="${e.ms}" class="text">${e.ms} ms</button></td><td>${esc(e.side||'会话')}</td><td>${esc(e.type)}</td><td class="name">${esc(e.text)}</td></tr>`).join(''),'labTable')}`:''}
 </section><details class="panel pad"><summary>授权与场景设置</summary><pre>${esc(JSON.stringify({plan:j.plan,ledger:d.ledger,intentions:d.intentions},null,2))}</pre></details>`)
 bindWave(main).catch(fail)
 main.querySelectorAll('[data-position]').forEach(el=>el.onclick=()=>{const a=main.querySelector('audio');a.currentTime=Math.max(0,+el.dataset.position/1000-.25);a.play().catch(fail)})
}
