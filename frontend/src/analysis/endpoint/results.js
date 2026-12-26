import {esc,link,options,outcomes} from '../../ui.js'
import {readInsights} from '../insights/data.js'
import {chart,ms,pct,wirePoints} from './chart.js'
import {stats} from './observed.js'

export const groups={all:'全部接话题',pause:'等待后接话',end:'直接接话'}
export function callLinks(row,slot){
 return [['A',row.a],[slot,row.b]].map(([label,v])=>v?.take?link('trace/'+v.take,label+' 时间轴','wave','text'):'').join('')
}
function observed(v,note){
 if(!v?.valid)return '缺测或待核'
 const status=v.wait==null?outcomes[v.verdict]:ms(v.wait)+(v.late?' · 过慢':'')
 return esc(status)+(v.gate?'<small>有撤回记录</small>':'')+(note?'<small>'+esc(note.label)+'</small>':'')
}
export function showResults(host,job,slot,rows){
 const columns=job.paired?['a','b']:['a']
 const points=Object.keys(groups).flatMap(group=>{
  const portion=rows.filter(r=>group==='all'||r.kind===group)
  return columns.map(side=>({...stats(portion,side),label:(side==='a'?'A':slot)+' · '+groups[group],side,group}))
 })
 const all=points.slice(0,columns.length)
 const fixes=rows.filter(r=>r.common&&r.a.early&&r.b?.wait!=null&&!r.b.late).length
 const excluded=job.rows.length-rows.length
 host.innerHTML=`<div class="epHead"><h2>实播表现</h2>
  <span class="small">${rows.length} 题次 · ${job.paired?'两版共同可判':'可判'} ${all[0].n} · 共同首声 ${all[0].delayN}${excluded?' · 范围外 '+excluded:''}</span></div>
 <div class="epSplit">
  <div class="epPlot">${chart(points,['句末到实播首声中位数（ms）','实播抢答率'])}</div>
  <div class="epTable"><table><thead><tr><th>点选范围</th><th>抢答</th><th>中位数 / 题次</th><th>无声 / 过慢</th><th>撤回¹</th></tr></thead>
  <tbody>${points.map((p,i)=>`<tr><th><button type="button" data-point="${i}" class="text epColor${i%columns.length}">${p.label}</button></th><td>${p.n?p.early+' / '+p.n:'—'}<small>${pct(p.rate)}</small></td>
  <td>${ms(p.wait)} / ${p.delayN}</td><td>${p.n?p.silent+' / '+p.late:'—'}</td><td>${p.n?p.gate:'—'}</td></tr>`).join('')}</tbody></table></div>
 </div>
 <p class="small">¹ 门控撤回、取消旧稿或撤销句末判断，且本通未实播抢答。按通去重。门控事件不能证明误截，缺少记录也不能证明没有撤回。</p>
 <details class="epHelp"><summary>分母与证据范围</summary><p>实播只取原任务要求接话的用例。缺少原标注条目的记录无法用于模拟。原判缺失、未完成、无助手轨或待核不纳入抢答率。无声计入可判分母。中位数另取各版都在同一句末后起声的题次，保留超过 3 秒的长等。等待题中，${rows.filter(r=>r.auto).length} 个题次的续说终点由原规则自动识别，只用于实播统计。</p>
 <p>接话判据按原报告留存。没有连续分数时无法从门控事件、响应创建或首个音频包反推检测曲线。下方模拟独立读取冻结边界，不预测实际开口。</p></details>
 <div class="epBar">
 <label>逐题查看<select data-group>${options(groups,'all')}</select></label>
 <label>实播情况<select data-hit>${options({'':'全部',fixed:'抢答后已按时',early:'任一版抢答',silent:'无声或过慢',gate:'撤回且未抢答',slower:'直接题变慢',missing:'不在共同分母',wrong:'按时但内容有风险'},'')}</select></label>
 <button type="button" data-content>核对已有内容意见</button>
 <label hidden data-notes>意见来源<select><option value="human">人工复核</option><option value="assisted">AI 辅助</option></select></label>
 <span class="small" data-info role="status"></span>
 </div><div class="epTable epScroll" data-rows></div>`
 const q=s=>host.querySelector(s)
 let insights=null
 const alive=()=>host.isConnected&&q('[data-group]')===group
 const group=q('[data-group]'),hit=q('[data-hit]'),info=q('[data-info]'),source=q('[data-notes] select')
 function list(){
  const entries=insights?.[source.value]?.entries
  const notes=r=>entries?.[r.number-1]
  const risk=r=>['a','b'].some(side=>{
   const reading=notes(r)?.[side]
   return reading?.timed&&reading.kind==='miss'
  })
  const chosen=rows.filter(r=>group.value==='all'||r.kind===group.value).filter(r=>{
   const both=[r.a,r.b].filter(Boolean)
   switch(hit.value){
    case 'fixed':return r.common&&r.a.early&&r.b?.wait!=null&&!r.b.late
    case 'early':return both.some(x=>x.early)
    case 'silent':return both.some(x=>x.silent||x.late)
    case 'gate':return both.some(x=>x.valid&&x.gate&&!x.early)
    case 'slower':return r.kind==='end'&&r.after&&r.b?.wait>r.a.wait
    case 'missing':return !r.common
    case 'wrong':return risk(r)
    default:return true
   }
  })
  info.textContent=chosen.length+' / '+rows.length+' 题次'+(job.paired&&all[0].n?' · 全部抢答转按时 '+fixes:'')+(entries?' · '+(source.value==='assisted'?'AI 辅助，非人工结论':'人工与已核实静音'):'')
  if(hit.value==='wrong'&&!entries){q('[data-rows]').innerHTML='<p>请先读取已有内容意见，不会启动模型。</p>';return}
  q('[data-rows]').innerHTML=chosen.length?`<table><thead><tr><th>题号 · 遍次</th><th>题型</th><th>A</th>${job.paired?'<th>'+slot+'</th>':''}<th>统计范围</th><th>原通话</th></tr></thead>
  <tbody>${chosen.map(r=>`<tr><th>#${r.number} · 第 ${r.round} 遍</th><td>${groups[r.kind]}</td>
   <td>${observed(r.a,notes(r)?.a)}</td>${job.paired?'<td>'+observed(r.b,notes(r)?.b)+'</td>':''}
   <td>${r.after?'抢答率及首声':r.common?'仅抢答率':'排除'}${risk(r)?'<small>按时但内容有风险</small>':''}</td>
   <td>${callLinks(r,slot)}${r.b?.take||r.a?.take?link('labels/answers/'+job.id+'~'+slot+'~'+(r.b?.take||r.a?.take),'复核','arrow','text'):''}</td></tr>`).join('')}</tbody></table>`:'<p>当前范围没有匹配的题次。</p>'
 }
 group.onchange=hit.onchange=source.onchange=list
 wirePoints(host,i=>{
  group.value=points[i].group;hit.value='';list()
  group.focus({preventScroll:true});group.scrollIntoView({block:'nearest'})
 })
 q('[data-content]').onclick=async e=>{
  const button=e.currentTarget
  button.disabled=true
  try{
   info.textContent='正在核对已保存的意见…'
   insights=await readInsights(job,alive,(i,n)=>{if(alive())info.textContent='核对中 '+i+' / '+n})
   if(!alive())return
   q('[data-notes]').hidden=!insights.assisted
   source.value=insights.assisted&&!insights.hasHuman?'assisted':'human'
   button.textContent='刷新内容意见'
   list()
  }catch{if(alive())info.textContent='内容意见暂不可用，请重试。'}
  finally{button.disabled=false}
 }
 list()
}
