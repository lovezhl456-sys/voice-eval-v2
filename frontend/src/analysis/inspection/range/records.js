import {supports,reasons} from '../pairs/eligibility.js'
import {pairResult} from '../provenance/retry.js'
import {trace,source} from '../provenance/ledger.js'
import {esc,chip} from '../../../ui.js'
import {groups,decisions,riskTitle} from '../data.js'
import {btn,ids,callBtn,status,ms,timeLink,option,info,summary} from '../format.js'
import {rowKey,pairName,slot} from './selection.js'

const labels={hit:'命中',in:'纳入的其他项',out:'排除'}
const title=c=>'第 '+c.n+' 题 · '+c.side+' · 第 '+c.item.row.round+' 遍'
const safe=v=>{const t=String(v??'');return '"'+(/^[=+@\t\r-]/.test(t)&&!/^-\d+$/.test(t)?"'":"")+t.replaceAll('"','""')+'"'}
const shortJob=id=>id?.slice(-12)
const turnFor=(c,turn)=>turn?c.turns.find(x=>x.turn===turn):c.turns.length===1?c.turns[0]:null
const pairedProof=(c,turn)=>{
 const t=c&&turnFor(c,turn)
 return [shortJob(c?.origin),c?.input,t?.rule?.revision,t?.human?.revision,t?.h?.outcome,t?.m?.outcome,t?.m?.guarded]
}
export function download(range,ctx){
 const {view:v,filters,prior,first}=ctx,side=slot(ctx),baseline=prior?.job.id
 const {metric,items:entries}=range,name=metric.key
 const csv=[['题号','遍次','版本列','分组','计入范围','原因','话轮','时间ms','执行','原判','内容与时序变化','证据类别','上限或截尾','人工结论','模型结论','复核用量状态','裁判修订摘要','实播意见修订','要点修订','标注末音ms','实测末音ms','实播首声ms','要点位置ms','结果位置ms','助手末音ms','完整性','比较范围','受检侧','基线执行','基线原判','候选执行','候选原判',
  '指标','统计单位','命中分子','纳入分母','排除数量','筛选行数','题目指纹','原判规则','计划摘要','批次尾码','较早基线尾码',
  '本行目标版本','本行原始投递','本行来源批次尾码','投递来源','本列输入组','原判变化','证据摘要','较早基线投递','较早基线目标','较早基线原判',
  'A 目标','A 投递','A 来源','候选目标','候选投递','候选来源',
  '批次末12位','较早基线末12位','较早基线判据','较早基线计划','较早基线来源批次末12位','较早基线状态','首轮汇总末12位','首轮判据','首轮计划','首轮同侧投递','首轮来源批次末12位','首轮同侧版本','首轮执行','首轮原判变化','首轮行为变化','首轮缺证原因',
  '行归属','本行来源批次末12位','独立输入组数','筛选状态','筛选列','筛选题型','使用本地查找','首轮A投递','首轮候选投递','原始列',
  ...['A','候选'].flatMap(k=>['来源批次末12位','输入组','要点修订','意见修订','人工意见','模型候选','候选受限'].map(label=>k+label))]].concat(entries.map(({cell:c,state,reason,turn,value,before})=>{
  const t=turnFor(c,turn)
  const base=metric.cross?before:null,original=metric.retry?before:null
  const hasPair=metric.paired||metric.retry
  const row=c.item
  return [c.n,row.row.round,metric.paired?pairName(v):c.side,groups[c.item.group],labels[state],reason,turn,value,c.run?.status,c.v,c.official?.change,t?.source,c.risks.has('tail')?'是':'否',
     t?.h?.outcome,t?.m?.outcome,t?.m&&!t.m.guarded?'有回执':'无回执',t?.judge?.judge?.slice(0,12),t?.human?.revision,t?.rule?.revision,t?.labelEndMs,t?.endMs,t?.voiceMs,
     t?.usefulMs,t?.keyMs,t?.lastMs,t?.h?.playback,pairName(v),side,metric.paired?row.first.run?.status:'',metric.paired?row.first.v:'',
     metric.paired?row.second.run?.status:'',metric.paired?row.second.v:'',
     name,metric.unit,metric.count,metric.total,metric.entries.length-metric.total,entries.length,row.row.fingerprint,
     v.job.plan.rules,v.job.plan.signature,ids(v.job.id),ids(baseline),c.run?.target,c.run?.id,ids(c.origin),source(c),c.input,row.row.change,
     c.state?.stamp,base?.run?.id,base?.run?.target,base?.v,
     ...(hasPair?[row.first.run?.target,row.first.run?.id,source(row.first),row.second?.run?.target,row.second?.run?.id,source(row.second)]:Array(6).fill('')),
     shortJob(v.job.id),shortJob(baseline),prior?.job.plan.rules,prior?.job.plan.signature,shortJob(base?.origin),base?.run?.status,
     original&&shortJob(first.job.id),original&&first.job.plan.rules,original&&first.job.plan.signature,original?.run?.id,shortJob(original?.origin),
     original?.run?.target,original?.run?.status,original?.item.row.change,original?.item.behavior,original?.item.second?.official?.reason,
     c.side,shortJob(c.origin),metric.distinct,filters.state,filters.side,filters.group,filters.q?'是':'否',
     original?.item.first.run?.id,original?.item.second?.run?.id,c.run?.slot,
     ...pairedProof(hasPair?row.first:null,turn),...pairedProof(hasPair?row.second:null,turn)]
 }))
 if(filters.reason)for(const [i,line]of csv.entries())line.push(i?reasons[filters.reason]:'筛选原报告原因')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(row=>row.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 a.download='评测分析-'+name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
export function table(range){
 const {metric,items:visible,last,page}=range
 return '<div class="ix-table"><table><thead><tr><th>题次与版本</th><th>原判</th><th>统计范围</th><th>提示与依据</th><th>复查</th></tr></thead><tbody>'+
  range.rows.map(({cell:c,state,reason,turn,value,before})=>{
   const t=turnFor(c,turn)
   const note=[...c.risks].slice(0,3).map(k=>riskTitle[k])
   const peer=metric.paired?c.item.first:null
   const earlier=metric.retry?'首轮汇总':'较早基线'
   const origin=trace(before||peer)+trace(c)
   const history=metric.retry?'<small>首轮 · '+esc(pairResult(before))+'</small><small>本次 · '+esc(pairResult(c))+'</small>':''
   const proof='<details class="ix-row-proof"><summary>投递与版本</summary>'+origin+
     '<small>题目指纹 '+esc(c.item.row.fingerprint||'未知')+'</small>'+
     [before,peer,c].filter(Boolean).map(x=>'<small>'+esc((x===before?earlier+' ':'')+x.side+' · '+(x.run?.target||'目标未知')+
      ' · 投递 '+(x.run?.id||'缺测')+' · 来源批次 '+(x.origin||'未知')+' · 独立输入组 '+(x.input??'未知'))+'</small>').join('')+'</details>'
   const opinion=x=>{
    const y=turnFor(x,turn)
    const evidence=[y?.h?'人工 v'+y.human.revision+' '+decisions[y.h.outcome]:'',y?.m?'模型候选 '+(y.m.guarded?'受限':decisions[y.m.outcome]):''].filter(Boolean)
    return evidence.length?x.side+' · 要点 v'+(y.rule?.revision||0)+' · '+evidence.join(' / '):''
   }
   const opinions=[peer,c].filter(Boolean).map(opinion).filter(Boolean).join('；')
   const name=peer?'第 '+c.n+' 题 · A 对 '+c.side+' · 第 '+c.item.row.round+' 遍':title(c)
   return '<tr tabindex="-1" data-row-key="'+esc(rowKey({cell:c,turn},metric.paired))+'"><td><strong>'+name+'</strong><small>'+esc(groups[c.item.group])+(turn?' · 第 '+turn+' 轮':'')+' · '+esc(c.item.row.title)+'</small></td>'+
    '<td>'+(peer?'A '+status(peer)+'<br>'+c.side+' ':'')+status(c)+(c.reused?'<small>引用原通话</small>':'')+(before?'<small>'+earlier+'</small>'+status(before):'')+proof+'</td><td>'+chip(labels[state],state==='out'?'amber':state==='hit'?'blue':'')+
    (value!=null?'<small>'+ms(value)+'</small>':'')+'</td><td>'+esc(reason||opinions||c.official?.change||'—')+history+
    '<small>'+esc([opinions&&reason?opinions:'',note.join(' · '),!reason&&c.official?.reason,c.state?.note].filter(Boolean).join(' · '))+'</small>'+
    (metric.key.startsWith('inputs')?'<small>输入组 '+(c.input||'待核')+'</small>':'')+'</td><td>'+
    (supports(metric)&&!range.delta?btn('pair:'+c.n,'双侧复听','secondary','ear'):'')+
    (before?.run?.result?metric.retry?timeLink(before,null,1,'首轮时间轴'):btn('prior:'+before.n+'-'+before.k+':1','基线复听','text','ear')+timeLink(before,null,1,'基线时间轴'):'')+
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
  (v.history.attempts?.length?btn('attempts','投递与重试','text'):'')+btn('download','导出当前筛选','secondary','upload')+btn('proof','本机核对 JSON','ghost')+btn('draft','用筛选题建复测草稿','secondary','repeat'))+
  info('原指标 '+metric.display+' · 单位 '+metric.unit+' · 纳入 '+metric.total+' · 排除 '+(metric.entries.length-metric.total)+
   '。下方筛选作用于当前清单、导出和草稿，不改原指标。核对文件含本机版本、投递标识及题目指纹。')+
  '<div class="ix-under">'+states.map(([k,t])=>btn('filter:'+k,t,k===filters.state?'selected':'ghost')).join('')+'<output id="ixCount" aria-live="polite"></output></div>'+
  '<div class="ix-fields"><input id="ixSearch" type="search" value="'+esc(filters.q)+'" placeholder="题号、题名、通话编号或本机转写" aria-label="查找题目">'+
  (metric.paired?chip(pairName(v)+' · 成对统计','blue'):sides.length<2?chip(sides[0]+' 版'):
   '<select id="ixSide" aria-label="选择版本">'+option('','全部版本',filters.side)+sides.map(k=>option(k,k+' 版',filters.side)).join('')+'</select>')+
  '<select id="ixGroup" aria-label="选择题型">'+option('','全部题型',filters.group)+[...new Set(v.rows.map(r=>r.group))].map(k=>option(k,groups[k],filters.group)).join('')+'</select>'+btn('reset','清空筛选','ghost')+'</div>'+
  (supports(metric)?'<div id="ixPairs"></div>':'')+
  '<div id="ixTable"'+(supports(metric)?' class="pr-rows"':'')+'>'+table(range)+'</div></section>'
}
