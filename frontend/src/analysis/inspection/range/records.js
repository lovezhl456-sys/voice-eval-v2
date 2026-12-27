import {esc,chip} from '../../../ui.js'
import {groups,decisions,riskTitle} from '../data.js'
import {btn,callBtn,status,ms,timeLink,option,info,summary} from '../format.js'
import {rowKey,pairName} from './selection.js'

const labels={hit:'命中',in:'纳入的其他项',out:'排除'}
const title=c=>'第 '+c.n+' 题 · '+c.side+' · 第 '+c.item.row.round+' 遍'
const safe=v=>{const t=String(v??'');return '"'+(/^[=+@\t\r-]/.test(t)&&!/^-\d+$/.test(t)?"'":"")+t.replaceAll('"','""')+'"'}
export function download(range,v,side){
 const {metric,items:entries}=range,name=metric.key
 const csv=[['题号','遍次','版本列','分组','计入范围','原因','话轮','时间ms','执行','原判','内容与时序变化','证据类别','上限或截尾','人工结论','模型结论','复核用量状态','裁判修订摘要','实播意见修订','要点修订','标注末音ms','实测末音ms','实播首声ms','要点位置ms','结果位置ms','助手末音ms','完整性','比较范围','受检侧','基线执行','基线原判','候选执行','候选原判']].concat(entries.map(({cell:c,state,reason,turn,value})=>{
  const t=turn?c.turns.find(x=>x.turn===turn):c.turns.length===1?c.turns[0]:null
  const row=c.item
  return [c.n,row.row.round,metric.paired?pairName(v):c.side,groups[c.item.group],labels[state],reason,turn,value,c.run?.status,c.v,c.official?.change,t?.source,c.risks.has('tail')?'是':'否',
     t?.h?.outcome,t?.m?.outcome,t?.m&&!t.m.guarded?'有回执':'无回执',t?.judge?.judge?.slice(0,12),t?.human?.revision,t?.rule?.revision,t?.labelEndMs,t?.endMs,t?.voiceMs,
     t?.usefulMs,t?.keyMs,t?.lastMs,t?.h?.playback,pairName(v),side,metric.paired?row.first.run?.status:'',metric.paired?row.first.v:'',
     metric.paired?row.second.run?.status:'',metric.paired?row.second.v:'']
 }))
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(row=>row.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 a.download='评测分析-'+name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
export function table(range){
 const {metric,items:visible,last,page}=range
 return '<div class="ix-table"><table><thead><tr><th>题次与版本</th><th>原判</th><th>统计范围</th><th>提示与依据</th><th>复查</th></tr></thead><tbody>'+
  range.rows.map(({cell:c,state,reason,turn,value})=>{
   const t=turn?c.turns.find(z=>z.turn===turn):c.turns.at(-1)
   const note=[...c.risks].slice(0,3).map(k=>riskTitle[k])
   const peer=metric.paired?c.item.first:null
   const opinion=t?.h?'人工'+decisions[t.h.outcome]:t?.m?'模型'+decisions[t.m.outcome]:null
   const name=peer?'第 '+c.n+' 题 · A 对 '+c.side+' · 第 '+c.item.row.round+' 遍':title(c)
   return '<tr tabindex="-1" data-row-key="'+esc(rowKey({cell:c,turn},metric.paired))+'"><td><strong>'+name+'</strong><small>'+esc(groups[c.item.group])+(turn?' · 第 '+turn+' 轮':'')+' · '+esc(c.item.row.title)+'</small></td>'+
    '<td>'+(peer?'A '+status(peer)+'<br>'+c.side+' ':'')+status(c)+(c.official?.reused?'<small>引用原通话</small>':'')+'</td><td>'+chip(labels[state],state==='out'?'amber':state==='hit'?'blue':'')+
    (value!=null?'<small>'+ms(value)+'</small>':'')+'</td><td>'+esc(reason||opinion||c.official?.change||'—')+
    '<small>'+esc(note.join(' · ')||c.official?.reason||c.state?.note||'')+'</small></td><td>'+
    (peer?.run?.result?callBtn(peer,'核对 A',turn||1)+timeLink(peer,peer.turns.find(t=>t.turn===(turn||1))?.voiceMs,turn||1,'A 时间轴'):'')+(c.run?.result?callBtn(c,peer?'核对 '+c.side:'查证',turn||t?.turn||1)+timeLink(c,t?.voiceMs,turn||t?.turn||1,peer?c.side+' 时间轴':'时间轴'):'暂无录音')+'</td></tr>'
  }).join('')+'</tbody></table></div>'+(visible.length?'':info('当前条件没有匹配项。请调整筛选或点击「清空筛选」，空结果不能导出或复测。'))+
  '<div class="ix-page"><small>命中筛选 '+visible.length+' '+metric.unit+' · 原范围 '+metric.entries.length+' '+metric.unit+' · 去重后 '+range.samples.length+' 题</small>'+
  btn('page:'+Math.max(1,page-1),'上一页','ghost')+'<span>'+page+' / '+last+'</span>'+btn('page:'+Math.min(last,page+1),'下一页','ghost')+'</div>'
}
export function ledger(v,range,filters){
 if(range.error)return '<section class="panel ix-box" id="ixLedger">'+info(range.error,'warn')+
  (range.rebase?btn('rebase','重新匹配较早基线'):range.repage?btn('firstPage','保留筛选，回到第一页'):btn('reset','清空筛选并重新核对'))+'</section>'
 const {metric,sides}=range
 const count=k=>metric.entries.filter(x=>x.state===k).length
 const states=[['','全部 '+metric.entries.length],...Object.entries(labels).map(([k,t])=>[k,t+' '+count(k)])]
 return '<section class="panel ix-box ix-ledger" id="ixLedger">'+summary(metric.title,metric.description,
  (v.history.attempts?.length?btn('attempts','投递与重试','text'):'')+btn('download','导出当前筛选','secondary','upload')+btn('draft','用筛选题建复测草稿','secondary','repeat'))+
  '<div class="ix-under">'+states.map(([k,t])=>btn('filter:'+k,t,k===filters.state?'selected':'ghost')).join('')+'<output id="ixCount" aria-live="polite"></output></div>'+
  '<div class="ix-fields"><input id="ixSearch" type="search" value="'+esc(filters.q)+'" placeholder="题号、题名、通话编号或本机转写" aria-label="查找题目">'+
  (metric.paired?chip(pairName(v)+' · 成对统计','blue'):sides.length<2?chip(sides[0]+' 版'):
   '<select id="ixSide" aria-label="选择版本">'+option('','全部版本',filters.side)+sides.map(k=>option(k,k+' 版',filters.side)).join('')+'</select>')+
  '<select id="ixGroup" aria-label="选择题型">'+option('','全部题型',filters.group)+[...new Set(v.rows.map(r=>r.group))].map(k=>option(k,groups[k],filters.group)).join('')+'</select>'+btn('reset','清空筛选','ghost')+'</div>'+
  '<div id="ixTable">'+table(range)+'</div></section>'
}
