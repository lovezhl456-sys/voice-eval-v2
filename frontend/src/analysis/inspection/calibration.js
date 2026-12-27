import {app,link,esc,chip} from '../../ui.js'
import {holdoutNote} from '../../shared/holdout.js'
import {dimensions,decisions} from './data.js'
import {summary,btn,info,ratio,percent,callBtn,ids,dollars} from './format.js'
import {calibration,pools,confusion} from './compare.js'
import {analysisCost} from './voice.js'

const words={hit:'正确检出',falseAlarm:'误报',miss:'漏检',clean:'正确通过'}
function row(label,name,q){
 const {hit,falseAlarm,miss}=q,n=hit.length
 const ppv=percent(n,n+falseAlarm.length),recall=percent(n,n+miss.length)
 return '<tr><td>'+esc(label)+'</td>'+Object.keys(words).map(k=>'<td>'+btn('cal:'+name+':'+k,String(q[k].length),'text')+'</td>').join('')+
  '<td>'+ppv+'</td><td>'+recall+'</td></tr>'
}
function hints(c){
 const count=c.versions.size,issues=[]
 if(count>1)issues.push('抽样包含不同的裁判版本，需分开校准')
 if(!c.risk.length||!c.control.length)issues.push('两类抽样尚未齐全，无法评价漏检情况')
 if(c.list.length<30)issues.push('已判样本较少')
 return (issues.length?info(issues.join('。')+'。','warn'):'')+
  info('结果只描述本页已抽样、同一证据的确定意见。分层抽样比例可能不同，没有按总体加权。未抽、不适用、待核和旧版判断不计入，不作为自动放行条件。')
}
function details(c,selection){
 if(!selection)return ''
 const [dim,item]=selection.split(':')
 const matrix=dim==='all'?c.matrix:confusion(c.list,dim)
 const list=matrix[item]
 if(!Array.isArray(list))return ''
 return '<div class="ix-detail"><h3>'+esc(dim==='all'?'整轮':dimensions[dim])+' · '+esc(words[item])+' · '+list.length+' 轮</h3>'+
  list.map(t=>'<div class="spread"><span>第 '+t.call.n+' 题 · '+t.call.side+' · 第 '+t.turn+' 轮</span><small>模型 '+esc(decisions[t.m.outcome])+' · 人工 '+esc(decisions[t.h.outcome])+'</small>'+
   callBtn(t.call,'查证',t.turn)+'</div>').join('')+'</div>'
}
export function calibrationPanel(v,m,selection){
 const c=calibration(v.turns),cost=analysisCost(v)
 const p=pools(v.turns)
 const bill=v.turns.filter(t=>t.judge&&t.m&&!t.m.guarded)
 const revisits=Object.keys(dimensions).map(k=>[k,v.turns.filter(t=>t.h?.ratings[k]==='NO'),v.turns.filter(t=>!t.h&&t.m?.ratings[k]==='NO')])
 return '<section class="panel ix-box">'+summary('复核抽样','一轮一票，随机选取未复核的检出或未检出轮次。提交前隐藏路线和模型建议。',btn('sample','随机盲抽','primary','ear'))+
  '<div class="ix-under">'+ratio(m.models,'已取得模型意见 '+c.judged.length)+ratio(m.checked,'人工已核 '+m.checked.count)+
  chip('待抽 · 检出 '+p.RISK.length+' 轮 · 未检出 '+p.CONTROL.length+' 轮')+
  chip('有效抽样 · 检出 '+c.risk.length+' · 未检出 '+c.control.length)+'</div>'+hints(c)+
  '<div class="ix-table"><table><thead><tr><th>判断项</th>'+Object.values(words).map(s=>'<th>'+s+'</th>').join('')+'<th>查准率</th><th>召回率</th></tr></thead><tbody>'+
  row('整轮结论','all',c.matrix)+Object.entries(dimensions).map(([k,l])=>row(l,k,confusion(c.list,k))).join('')+'</tbody></table></div>'+
  details(c,selection)+'<p>查准率看模型报出的问题中有多少被人工确认。召回率看人工确认的问题中有多少被模型发现。点击四类数量可查原始轮次。</p></section>'+
  '<section class="panel ix-box">'+summary('回答问题分布','一次回答可同时漏掉对象和条件。已核与待核分列。')+
  '<div class="ix-grid">'+revisits.map(([k,h,a])=>'<button class="ix-metric" data-ix="metric:dim'+k+'"><span>'+dimensions[k]+'</span><strong>'+h.length+' <small>人工确认</small></strong><small>仅模型提示 '+a.length+' 轮</small></button>').join('')+'</div></section>'+
  '<section class="panel ix-box">'+summary('复核成本与工作量','只列本报告所引用的原始复核回执，按复核任务去重。日累计以共享网关账本为准。')+
  '<div class="ix-lineage">'+[['已知用量费用',dollars(cost.spent)],['未确认费用',cost.unknown+' 项'],['计时完整',c.measured.length+' 通'],['每百通估算',c.minutes!=null?c.minutes+' 分钟':'样本不足']].map(([k,s])=>'<div><small>'+k+'</small><strong>'+s+'</strong></div>').join('')+'</div>'+
  info('人工用时按本页最近一次完整逐轮复核的窗口时长估算，含停留时间。至少 10 通完整用时后折算。未知费用不按零元认定。')+
  '<details class="ix-details"><summary>回执与复听明细</summary>'+bill.map(t=>'<div class="spread"><small>第 '+t.call.n+' 题 · '+t.call.side+' · 第 '+t.turn+' 轮 · '+esc(t.judge.result.model)+' · '+ids(t.judge.judge)+'</small>'+
   '<span>'+t.m.inputTokens+' 入 / '+t.m.outputTokens+' 出 · '+dollars(t.judge.result.nanoUsd)+'</span>'+callBtn(t.call,'查看',t.turn)+'</div>').join('')+
   c.measured.map(x=>'<div class="spread"><small>第 '+x.call.n+' 题 · '+x.call.side+' · 人工 '+x.seconds+' 秒</small>'+callBtn(x.call)+'</div>').join('')+'</details></section>'+
  '<section class="panel ix-box">'+summary('留出组与跟踪','已接触的语料适合回归。评估泛化能力时，需要单独登记新录音组与说话人。')+
  holdoutNote(v.job.cohort)+'<div class="ix-under">'+link('labels','管理语料','sets')+link('sets','回归集','sets')+
   (app.trends?link('issues/'+v.job.id,'问题历史','sets')+link('trends','趋势对比','jobs'):'')+
   link('blind','正式盲评','ear')+'</div></section>'
}
