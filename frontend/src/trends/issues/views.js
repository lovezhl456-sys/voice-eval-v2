import {app,esc,link,chip,rows,date,outcomes,statuses,connectors,routes,modes,title,options,button,empty} from '../../ui.js'
export const symptom=k=>({MANUAL:'人工标记',WITHDRAWN:'疑似撤回后未再接话',REVIEW_NOTE:'当前复核意见存疑',...outcomes})[k]||k
export const actionNames={OPEN:'确认并固定',HANDLE:'记录处置',VERIFY:'确认新采验证',LINK:'关联到已有问题',UNLINK:'解除关联',
 SPLIT:'拆分为新问题',MERGE:'合并到其他问题',CORRECT:'更正名称或听点',DISMISS:'撤销确认',REOPEN:'重新确认'}
export const scopeLabel=s=>[s.family,connectors[s.kind]||s.kind,routes[s.mode]||s.mode,s.route.slice(0,9),s.rules,
 s.scene.split('/').map(k=>modes[k]||({WAIT:'等待续说',REPLY:'直接接话',STOP:'打断停声',CONTINUE:'附和不停',ASR:'原话识别'})[k]||k).join(' · ')].join(' / ')
export const name=r=>(r.originalNo?'原题 '+r.originalNo+' · ':'')+r.question+' · 第 '+r.round+' 遍'
export const label=r=>r.title+' · '+r.slot+' · '+r.version+' · '+name(r)
export const point=(r,p={})=>'calls/'+r.id+'/'+(p.turn||1)+(p.ms!=null?'?ms='+p.ms:'')
const act=(action,label,run,card='',style='text')=>'<button type="button" class="'+style+'" data-issue-action="'+action+
 '" data-run="'+esc(run)+'" data-card="'+esc(card)+'">'+esc(label)+'</button>'

const show=(run,pin={})=>run.duration?link(point(run,pin),'复听','ear','text')+
 link(point(run,pin).replace('calls/','trace/'),'时间轴',null,'text'):''
const batch=r=>link('report/'+r.job+(r.slot==='A'?'':'/all?vs='+r.slot),'报告',null,'text')
const original=r=>!r.reference&&['DONE','FAILED'].includes(r.status)
const canRetry=r=>original(r)&&['COMPLETED','PARTIAL'].includes(r.jobState)
const buttons=r=>canRetry(r)?act('retry','复测草稿',r.id):''
const mark=r=>original(r)?act('OPEN','固定此处',r.id)+act('LINK','关联',r.id):''
const describe=r=>esc(name(r))+'<p>'+esc(r.title)+' · '+r.slot+' · '+esc(r.version)+'</p>'
const badge=k=>chip(k,k.startsWith('复发')?'red':k==='新采达标'||k==='已验证'?'green':k==='待验证'||k==='缺测'?'amber':'blue')
const batchName=r=>esc(r.version)+' · '+date(r.at)
export function groupView(g,i,data){
 const {byId}=data,first=byId.get(g.first),last=byId.get(g.last)
 const recurs=g.steps.filter(s=>s.state==='复发').length
 const gaps=g.steps.some(s=>s.gap)
 const lastStep=g.steps.findLast(s=>!['引用旧通话','同批对照'].includes(s.state))
 return `<details class="panel issueGroup" data-index="${i}">
 <summary><div><h3>${esc(symptom(g.symptom))}　${badge(recurs?'复发 '+recurs+' 次':lastStep?.state||'待核')}</h3>
 <p>${esc(scopeLabel(g.scope))}</p></div>
 <div><strong>${g.affected} ${g.judged?'/ '+g.judged:''}</strong> ${g.judged?'受影响 / 可判输入':'个受影响输入'}<p>${g.occurrences} / ${g.attempts} 个原始题次</p></div>
 <div>首次 · ${batchName(first)}<p>最近 · ${batchName(last)}</p></div></summary>
 <div class="issueInside"><p>典型题次　${esc(name(last))} ${show(last,{ms:last.cue})}</p>
 <p class="small">${gaps?'存在未覆盖或证据不足的批次，连续性已中断。':''}
 ${g.symptom==='WITHDRAWN'?'原判无声，出现清除或撤回事件，后续未见首声事件。需复听确认原因。':''}
 ${g.symptom==='REVIEW_NOTE'?'只列当前复核疑点，改判不触发修复或复发。':''}
 相同症状不代表共同原因。新采达标只说明本次自动结果，问题处置另行记录。</p>
 <div data-issue-steps></div></div></details>`
}
export function timeline(list,data,group,nav=''){
 const records=list.map(s=>{
  const r=data.byId.get(s.run)
  return `<tr><td>${canRetry(r)?'<input type="checkbox" data-issue-check="'+r.id+'" aria-label="选择 '+esc(name(r))+'">':''}</td>
  <td>${describe(r)}<p>${date(r.at)}</p></td><td>${badge(s.state)}
   ${s.gap?'<p>连续性中断</p>':''}<p>${esc(outcomes[r.verdict]||statuses[r.status]||'缺测')}</p></td>
  <td>${r.reference?link('calls/'+r.reference,'查看原记录'):show(r,{ms:r.cue})+batch(r)}${buttons(r)}</td>
  <td>${app.admin&&(!group||r.symptoms.includes(group.symptom))?mark(r):''}</td></tr>`
 }).join('')
 return '<div class="buttons">'+act('selected','按勾选题次起草复测','','','secondary')+
  '<small>每份草稿限同一批次、同一版本，保留原遍次。</small><small data-issue-count></small>'+nav+'</div>'+
  rows(['选取','原题与版本','症状与原判','证据与复测','追踪'],records,'issueRows')
}
function history(c,data){
 return '<details><summary>变更记录 · '+c.log.length+'</summary><ol>'+c.log.map(({event:e,at,seq})=>{
  const r=data.byId.get(e.run)
  return '<li><b>#'+seq+' · '+esc(actionNames[e.action])+'</b>　'+date(at)+' · '+esc(e.note)+
   (e.title?' · '+esc(e.title):'')+(e.other?' · 合并至 '+esc(e.other.slice(0,6)):'')+
   (e.action==='SPLIT'?' · 拆出 '+esc(e.requestId.slice(0,6)):'')+
   '<p>'+(r?esc(name(r))+' · '+esc(r.version)+' · 第 '+e.turn+' 轮'+(e.ms!=null?' · '+e.ms+' ms':'')+
   show(r,e):'原记录在当前范围外')+'</p></li>'
 }).join('')+'</ol></details>'
}
export function cardView(c,data,expand){
 const r=data.byId.get(c.links.find(p=>data.byId.has(p.run)).run)
 const edit=app.admin&&!c.merged&&c.links.every(p=>data.byId.has(p.run))
 const pending=c.state!=='已撤销'
 const action=(k,id=r.id)=>act(k,actionNames[k],id,c.id)
 const controls=edit?(pending?action('HANDLE')+action('MERGE')+action('DISMISS'):action('REOPEN')):''
 const recurrence=!c.merged&&pending?data.relapses?.[c.id]:null
 const links=c.links.map(p=>{
  const relapse=data.byId.get(recurrence?.[p.run])
  const v=data.byId.get(p.run),checked=data.byId.get(c.checks[p.run])
  if(!v)return '<p>该题次不在当前范围内</p>'
  return `<div class="issueSource"><div>${describe(v)}第 ${p.turn} 轮${p.ms!=null?' · '+p.ms+' ms':''}${show(v,p)}${batch(v)}
   ${checked?'<p>已验证 · '+batchName(checked)+show(checked)+batch(checked)+'</p>':c.checks[p.run]?'<p>验证记录在当前范围外</p>':''}
   ${relapse?'<p>'+badge('复发线索')+' '+batchName(relapse)+show(relapse)+batch(relapse)+(edit&&pending?act('LINK','关联此通话',relapse.id):'')+'</p>':''}</div>
   <div class="buttons">${buttons(v)}${edit&&pending?action('VERIFY',v.id)+action('CORRECT',v.id)+
    (c.links.length>1?action('SPLIT',v.id)+action('UNLINK',v.id):''):''}</div></div>`
 }).join('')
 return `<details class="panel issueCard pad" data-issue-id="${c.id}" ${expand?'open':''}>
  <summary>${badge(c.state)} ${recurrence?badge('复发待核'):''}　${esc(c.title)} · ${esc(c.id.slice(0,6))} · ${c.links.length} 条证据</summary>
  <p>${esc(symptom(c.symptom))} · ${esc(scopeLabel(r.scope))}</p>${links}
  <div class="buttons">${controls}${c.merged?'已合并到 '+esc(c.merged.slice(0,6)):''}</div>
  ${history(c,data)}</details>`
}
function focusView(r,p){
 return '<section class="panel pad issueFocus"><div><b>当前听点 · '+esc(name(r))+'</b><p>'+esc(r.scope.family)+' · '+esc(r.version)+
  ' · 第 '+p.turn+' 轮'+(p.ms!=null?' · '+p.ms+' ms':'')+' · '+esc(outcomes[r.verdict]||statuses[r.status])+'</p></div>'+
  '<div class="buttons">'+show(r,p)+buttons(r)+(app.admin?mark(r):'')+'</div></section>'
}

export function deskView(data,{scoped,job,windowed,focusId,focus,locationPin},state){
 const sourceJob=scoped[0]?.title
 const back=job?link('report/'+job,'返回报告','back'):''
 const scope=windowed?'当前趋势段及所选题次':job?'聚焦「'+(sourceJob||'当前批次')+'」的关联问题，分母按跨批完整记录统计':'全部已结束的固定批次'
 const header=title('跨批问题',scope+'。按采集时间追踪，同题同遍才判定变化。',
  back+link('trends','版本趋势','jobs')+((job||windowed)?link('issues','全部批次','back'):'')+
  (app.admin?'':button('unlock','管理授权','gear')))
 if(!data.runs.length){
  return header+empty('没有可观察的原始题次','只纳入已结束的固定评测，示例、自然来电和旧归档单独保留。',link('jobs','评测任务'))
 }
 const families=[...new Set(data.runs.map(r=>r.scope.family))]
 const symptoms=[...new Set([...data.groups.map(g=>g.symptom),...data.cards.map(c=>c.symptom)])]
 const missing=data.runs.length-data.originals-data.references
 const notice=focusId&&!focus?'指定的原始记录不在此范围内。':job&&!sourceJob?'此批次尚未结束，或不属于固定评测。':''
 return header+`<div class="issueDesk"><section class="panel pad"><div class="issueStats">
   <div><strong>${data.affected} / ${data.originals}</strong> 有异常或复核线索的原始题次</div>
   <div>${data.groups.length} 组症状　·　${data.cards.length} 条人工记录　·　补跑引用 ${data.references}　·　缺测 ${missing}</div></div>
   <p class="small">一通可有多个症状，合计按原始通话去重。沿用基线不重复计数。症状分母按同条件下可判的实际输入去重，分子为至少一次检出的输入。中间缺测不推断修复。</p>
   ${!app.admin?'<p class="small">当前只读。启用管理权限后可确认、处置、更正和拆合问题。</p>':''}
   ${notice?'<p role="status">'+notice+'</p>':''}
   <form class="issueFilter"><label>查找题目、版本或问题<input type="search" name="needle" value="${esc(state.text)}"></label>
   <label>系统系列<select name="family">${options(Object.fromEntries([['','全部系列'],...families.map(k=>[k,k])]),state.family)}</select></label>
   <label>症状<select name="symptom">${options(Object.fromEntries([['','全部症状'],...symptoms.map(k=>[k,symptom(k)])]),state.symptom)}</select></label>
   <button type="reset">清空筛选</button></form></section>
   ${focus?focusView(focus,locationPin):''}
   <div class="tabs" aria-label="问题视图"><button data-tab="groups">症状聚合</button><button data-tab="cards">人工追踪</button>
   <button data-tab="runs">原始题次</button></div>
   <div id="issueResults"></div></div>`
}
