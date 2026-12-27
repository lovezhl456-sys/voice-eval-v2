import {esc,chip,link} from '../../ui.js'
import {groups,decisions,riskTitle} from './data.js'
import {btn,callBtn,status,ms,timeLink,option,info,summary} from './format.js'
import {diagnosis} from './diagnosis.js'

const labels={hit:'命中',in:'纳入的其他项',out:'排除'}
const title=c=>'第 '+c.n+' 题 · '+c.side+' · 第 '+c.item.row.round+' 遍'
export function selection(v,m,key){
 if(key==='all')return {key,title:'全部原始记录',description:'按题次查看全部通话。没有新录音的记录保留原状态。',unit:'通',entries:v.calls.map(cell=>({cell,state:'hit'}))}
 return m[key]||m.risks
}
const safe=v=>{const t=String(v??'');return '"'+(/^[=+@\t\r-]/.test(t)&&!/^-\d+$/.test(t)?"'":"")+t.replaceAll('"','""')+'"'}
export function download(name,entries){
 const csv=[['题号','遍次','版本列','分组','计入范围','原因','话轮','时间ms','执行','原判','内容与时序变化','证据类别','上限或截尾','人工结论','模型结论','复核用量状态','裁判修订摘要','实播意见修订','要点修订','标注末音ms','实测末音ms','实播首声ms','要点位置ms','结果位置ms','助手末音ms','完整性']].concat(entries.map(({cell:c,state,reason,turn,value})=>{
  const t=turn?c.turns.find(x=>x.turn===turn):c.turns.length===1?c.turns[0]:null
  return [c.n,c.item.row.round,c.side,groups[c.item.group],labels[state],reason,turn,value,c.run?.status,c.v,c.official?.change,t?.source,c.risks.has('tail')?'是':'否',
     t?.h?.outcome,t?.m?.outcome,t?.m&&!t.m.guarded?'有回执':'无回执',t?.judge?.judge?.slice(0,12),t?.human?.revision,t?.rule?.revision,t?.labelEndMs,t?.endMs,t?.voiceMs,
     t?.usefulMs,t?.keyMs,t?.lastMs,t?.h?.playback]
 }))
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(row=>row.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 a.download='评测分析-'+name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
export function pick(metric,filters){
 const q=filters.q.trim().toLowerCase().replace(/^#/,'')
 return metric.entries.filter(({cell:c,state})=>
   (!filters.state||filters.state===state)&&(!filters.side||filters.side===c.side)&&(!filters.group||c.item.group===filters.group)&&
   (!q||(/^\d+$/.test(q)?c.n===Number(q):[c.item.row.title,c.run?.id,...c.turns.flatMap(t=>[t.result?.customer.text,t.result?.assistant.text])].some(x=>x?.toLowerCase().includes(q)))))
}
export function table(metric,filters){
 const visible=pick(metric,filters)
 const pageSize=18,last=Math.max(1,Math.ceil(visible.length/pageSize)),page=Math.min(last,filters.page)
 return '<div class="ix-table"><table><thead><tr><th>题次与版本</th><th>原判</th><th>统计范围</th><th>提示与依据</th><th>复查</th></tr></thead><tbody>'+
  visible.slice((page-1)*pageSize,page*pageSize).map(({cell:c,state,reason,turn,value})=>{
   const t=turn?c.turns.find(z=>z.turn===turn):c.turns.at(-1)
   const note=[...c.risks].slice(0,3).map(k=>riskTitle[k])
   const peer=metric.unit==='题次'&&c.item.second?c.item.first:null
   const opinion=t?.h?'人工'+decisions[t.h.outcome]:t?.m?'模型'+decisions[t.m.outcome]:null
   return '<tr><td><strong>'+title(c)+'</strong><small>'+esc(groups[c.item.group])+(turn?' · 第 '+turn+' 轮':'')+' · '+esc(c.item.row.title)+'</small></td>'+
    '<td>'+(peer?'A '+status(peer)+'<br>'+c.side+' ':'')+status(c)+(c.official?.reused?'<small>引用原通话</small>':'')+'</td><td>'+chip(labels[state],state==='out'?'amber':state==='hit'?'blue':'')+
    (value!=null?'<small>'+ms(value)+'</small>':'')+'</td><td>'+esc(reason||opinion||c.official?.change||'—')+
    '<small>'+esc(note.join(' · ')||c.official?.reason||c.state?.note||'')+'</small></td><td>'+
    (peer?.run?.result?callBtn(peer,'核对 A',turn||1):'')+(c.run?.result?callBtn(c,peer?'核对 '+c.side:'查证',turn||t?.turn||1)+timeLink(c,t?.voiceMs,turn||t?.turn||1):'暂无录音')+'</td></tr>'
  }).join('')+'</tbody></table></div>'+(visible.length?'':info('这个范围暂时没有通话。可切回全部或清空筛选。'))+
  '<div class="ix-page"><small>命中筛选 '+visible.length+' '+metric.unit+' · 原范围 '+metric.entries.length+' '+metric.unit+'</small>'+
  btn('page:'+Math.max(1,page-1),'上一页','ghost')+'<span>'+page+' / '+last+'</span>'+btn('page:'+Math.min(last,page+1),'下一页','ghost')+'</div>'
}
export function ledger(v,metric,filters){
 const count=k=>metric.entries.filter(x=>x.state===k).length
 const states=[['','全部 '+metric.entries.length],...Object.entries(labels).map(([k,t])=>[k,t+' '+count(k)])]
 return '<section class="panel ix-box ix-ledger" id="ixLedger">'+summary(metric.title,metric.description,
  (v.history.attempts?.length?btn('attempts','投递与重试','text'):'')+btn('download','导出当前筛选','secondary','upload')+btn('draft','用筛选题建复测草稿','secondary','repeat'))+
  '<div class="ix-under">'+states.map(([k,t])=>btn('filter:'+k,t,k===filters.state?'selected':'ghost')).join('')+'</div>'+
  '<div class="ix-fields"><input id="ixSearch" type="search" value="'+esc(filters.q)+'" placeholder="题号、题名、通话编号或本机转写" aria-label="查找题目">'+
  '<select id="ixSide" aria-label="选择版本">'+option('','全部版本',filters.side)+v.sides.map(a=>option(a[0].side,a[0].side+' 版',filters.side)).join('')+'</select>'+
  '<select id="ixGroup" aria-label="选择题型">'+option('','全部题型',filters.group)+[...new Set(v.rows.map(r=>r.group))].map(k=>option(k,groups[k],filters.group)).join('')+'</select>'+btn('reset','清空筛选','ghost')+'</div>'+
  '<div id="ixTable">'+table(metric,filters)+'</div></section>'
}
export function attemptList(f){
 return '<section class="panel ix-box">'+summary('同题每一次投递','按实际执行顺序列出。引用不重复计入，恢复的同版通话保留首次失败。')+
  '<div class="ix-table"><table><thead><tr><th>题次</th><th>首次</th><th>重试</th><th>处理结果</th></tr></thead><tbody>'+f.entries.slice().sort((a,b)=>b.retry.length-a.retry.length).map(e=>{
    const show=t=>t?link('trace/'+t.id,t.status==='DONE'?'完成':'失败','wave','text'):'—'
    return '<tr><td>'+title(e.cell)+'</td><td>'+show(e.first)+'</td><td>'+e.retry.map(show).join(' · ')+'</td><td>'+(!e.first?'本链无实测':e.restored?'同版恢复':e.first.status==='FAILED'?'仍失败':'完成')+'</td></tr>'
  }).join('')+'</tbody></table></div></section>'
}
export function diagnosticList(v,filter=''){
 const list=v.calls.map(cell=>({cell,...diagnosis(cell)}))
 const stages=['全部',...new Set(list.flatMap(r=>r.notes.map(n=>n.stage)))]
 const found=list.filter(d=>d.notes.some(n=>!filter||n.stage===filter)).sort((a,b)=>Number(b.cell.failed)-Number(a.cell.failed)||Number(b.cell.early)-Number(a.cell.early)||b.notes.length-a.notes.length)
 const seen=list.filter(r=>r.hasGateway).length
 return '<section class="panel ix-box">'+summary('异常诊断','每通可有多个线索。原判、实测、上报和推断分别呈现。',btn('metric:all','全部记录','text','arrow'))+
 info('当前有 '+seen+' 通含网关上报点。未上报的阶段只能核对收发和波形，不能断言该阶段没有执行。')+
 '<div class="ix-under">'+stages.map(k=>{
  const name=k==='全部'?'':k
  return btn('stage:'+name,k+' '+list.filter(r=>r.notes.some(n=>!name||n.stage===name)).length,filter===name?'selected':'ghost')
 }).join('')+'</div></section>'+
 (found.map(({cell:c,notes})=>{
  const show=notes.filter(n=>!filter||n.stage===filter)
  return '<article class="panel ix-case"><div class="spread"><div><b>'+title(c)+'</b>　'+status(c)+'</div><div class="buttons">'+callBtn(c,'听原声',c.turns.at(-1)?.turn)+timeLink(c,show[0].ms)+'</div></div>'+
   show.map(n=>'<div class="ix-why"><div>'+chip(n.stage,n.stage==='缺证'?'amber':'blue')+'<small>'+esc(n.confidence)+'</small></div><div><h3>'+esc(n.label)+'</h3><p>'+esc(n.why)+'</p><small>'+esc(n.check)+'</small></div>'+(n.ms!=null?timeLink(c,n.ms):'')+'</div>').join('')+'</article>'
 }).join('')||info('没有符合当前筛选的已记录异常。'))
}
