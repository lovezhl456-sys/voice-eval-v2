import {esc,link,chip} from '../../ui.js'
import {headline} from './data.js'
import {familyStats} from './compare.js'
import {btn,summary,ratio,metric,percent,ms,trackName,compact,meter,ids,info} from './format.js'

const jump=(key)=>' data-ix="metric:'+key+'"'
// 等待双轨时先给出原报告已经确定的事实。此时不开放明细、复测和冻结。
export function preliminary(v,side){
 const h=headline(v.job)
 const pair=v.job.paired?'A 对 '+v.candidate:'A 版'
 const checked=side==='b'&&v.job.paired?v.candidate:'A'
 return '<section id="ixPreliminary" class="ix panel pad" role="status"><h2>评测分析 · '+esc(pair)+' · 检查 '+esc(checked)+'</h2>'+
  '<p>'+esc(v.job.title)+'　·　批次 '+esc(ids(v.job.id))+'　·　判据 '+esc(v.job.plan.rules||'未知')+'</p>'+
  '<div class="ix-lineage"><div>执行完成<strong>'+h.firstPass+' / '+h.total+' 通</strong></div>'+
  '<div>执行失败<strong>'+h.failed+' 通</strong></div><div>待执行或缺测<strong>'+h.pending+' 通</strong></div>'+
  (v.job.paired?'<div>行为共同可判<strong>'+h.compared+' / '+v.rows.length+' 题次</strong></div>':'')+'</div>'+
  info('已读取本次原报告。正在核对基线、投递来源、双轨与人工修订…')+'</section>'
}
function primary(m){
 const ok=m.done.count,total=m.done.total
 return '<button type="button" class="ix-total"'+jump('done')+'><span class="ix-disc" style="--share:'+Number(total?ok*100/total:0)+'%"><b>'+percent(ok,total)+'</b></span>'+
 '<span><strong>'+ok+' <small>/ '+total+' 通</small></strong><small>执行完成 · 不代表答对</small></span></button>'
}
function scope(v,m,first){
 const two=v.job.paired
 const h=headline(v.job)
 const message=!two?'本次只测一个版本。':h.lost?
 '原报告标记 '+h.lost+' 项退步，其中 '+h.errors+' 项为执行失败。按行为判据确认 '+h.changed+' 项退步。':
 '当前行为共同可判 '+h.compared+' / '+v.rows.length+' 题次。其余需先核对证据。'
 const steps=v.job.plan?.steps||[]
 const ref=m.reuse.count
 const initial=first&&headline(first.job)
 const recovery=initial?'<div class="ix-recovery"><div><b>同版补测</b>　'+
  ratio(m.restored,'恢复执行 '+m.restored.count+' 通')+(m.newKnown?ratio(m.newKnown,'新增行为可判 '+m.newKnown.count+' 题次'):'')+
  link('report/'+first.job.id+'/all?vs='+v.candidate,'核对首轮汇总','jobs','text')+'</div><small>首轮 → 本报告　完成 '+initial.firstPass+' → '+h.firstPass+' / '+h.total+
  ' 通'+(two?'　行为可判 '+initial.compared+' → '+h.compared+' / '+v.rows.length+' 题次　行为退步 '+initial.changed+' → '+h.changed+' 题次':'')+'</small></div>':''
 return '<section class="panel ix-hero">'+recovery+'<div class="ix-lead">'+primary(m)+'<div class="ix-leadText"><h2>'+esc(message)+'</h2><p>'+
  esc('当前所选 '+v.rows.length+' 题次 · 本报告计划新执行 '+steps.filter(t=>!t.reuse&&['A',v.candidate].includes(t.slot)).length+' 通 · 引用 '+ref+' 通。')+
  ' '+(h.pending?'尚有 '+h.pending+' 通未结束或缺测。':'')+'</p></div></div>'+
  '<div class="ix-grid">'+metric(m.failed,'执行失败','含同批已引用的失败','red')+
  (two?metric(m.lost,'行为退步','分母为双方共同可判题次','amber')+metric(m.fixed,'行为修复','原判与复核分开保留','green')+metric(m.unknown,'行为待核','含执行失败和缺证'):
  metric(m.early)+metric(m.tail)+metric(m.pending))+
  '</div><div class="ix-under">查看依据 '+(two?ratio(m.original,'原规则退步 '+m.original.count)+ratio(m.errorLoss,'其中执行失败 '+m.errorLoss.count)+
  ratio(m.fixedTime,'仅时序改善 '+m.fixedTime.count)+ratio(m.known,'行为可判 '+m.known.display)+ratio(m.bothFailed,'双方仍失败 '+m.bothFailed.count+' 题次'):'')+ratio(m.reuse,'引用 '+ref+' 通')+ratio(m.fresh,'新采完成 '+m.fresh.count+' 通')+ratio(m.pending,'缺测或待执行 '+m.pending.count)+'</div></section>'
}
function latency(v,m){
 const same=v.job.paired, valid=v.times.filter(t=>t.common)
 const ceiling=Math.max(1,...valid.flatMap(t=>t.values))
 let note=''
 if(same&&valid.length){
  const a=v.scope.timing.all.series[0],b=v.scope.timing.all.series[1]
  const diff=b.p95-a.p95
  note=info('相对 A，'+v.candidate+' 的 P95 '+(diff===0?'持平':(diff>0?'慢 ':'快 ')+ms(Math.abs(diff)))+'。逐轮比较有 '+m.slower.count+' 轮更慢。首声只衡量开口时机。')
 }
 return '<section class="panel ix-box">'+summary('首声等待',valid.length+' 轮纳入 · '+(v.times.length-valid.length)+' 轮排除 · 原报告判据',same?ratio(m.slower,'查看逐轮差值'):'')+
 '<div class="ix-latency">'+v.sides.map(side=>{
  const k=side[0].side,s=valid.map(t=>t.values[side[0].k==='a'?0:1]).slice().sort((a,b)=>a-b)
  const bars=s.length?s.map(t=>'<i style="height:'+Math.max(3,100*t/ceiling)+'%"></i>').join(''):'<span class="small">暂无可计时话轮</span>'
  return '<div class="ix-plot"><b class="ix-slot '+k+'">'+k+'</b><button type="button" class="ix-spark '+k+'"'+jump('p95'+k)+' aria-label="'+k+' 首声从快到慢，查看话轮">'+bars+'</button><div><small>P50</small>'+ratio(m['p50'+k])+'</div><div><small>P95</small>'+ratio(m['p95'+k])+'</div></div>'
 }).join('')+'</div>'+note+'</section>'
}
function waiting(v,m,side){
 if(!v.rows.some(r=>r.group==='WAIT'||r.group==='REPLY'))return ''
 const count=m['full'+(side==='b'&&v.job.paired?v.candidate:'A')]
 return '<section class="panel ix-box">'+summary('等待时抢答','按行查看同一批录音在不同分母下的结果',ratio(count,'接话题可判 '+count.display))+
  ['rush','judgeable',...(v.job.paired?['common']:[])].map((k,i)=>'<div class="ix-ratioRow"><span>'+['全部等待题','本路可以判断','双方都能判断'][i]+'</span><div>'+
    v.sides.map(arr=>{const id=arr[0].side,n=m[k+id];return '<button class="ix-ratio" type="button"'+jump(n.key)+'><b>'+id+'</b>'+meter(n.count,n.total,id)+'<strong>'+n.display+'</strong><small>'+percent(n.count,n.total)+'</small></button>'}).join('')+'</div></div>').join('')+
   '<div class="ix-under">标注接话题'+v.sides.map(arr=>{const id=arr[0].side,n=m['reply'+id];return ratio(n,id+' 按时 '+n.display)}).join('')+'</div></section>'
}
function lineage(v,side){
 const f=familyStats(v)
 if(f.chain.length<2)return ''
 const success=f.first.filter(x=>x.first.status==='DONE').length
 const n=f.entries.reduce((sum,e)=>sum+e.retry.length,0)
 const pending=f.entries.filter(e=>e.latest?.status==='FAILED').length
 return '<section class="panel ix-box">'+summary('首跑与同版补测','沿相同输入、遍次和目标追踪补跑链，不把引用算作新投递。下列统计包含关联的后续批次，执行恢复不能证明行为改善。',btn('attempts','核对每次投递','text','arrow'))+
  (f.incomplete?info('补跑链或引用来源可能不完整，以下只描述可见记录。','warn'):'')+
  '<div class="ix-lineage">'+[['首次执行成功',success+' / '+f.first.length],['另行重试',n+' 通'],['同版执行恢复',f.restored.length+' 通'],['末次实测仍失败',pending+' 通']].map(([a,b])=>'<button data-ix="attempts"><small>'+a+'</small><strong>'+b+'</strong></button>').join('')+'</div>'+
  '<details class="ix-details"><summary>查看 '+f.chain.length+' 个关联批次</summary>'+f.chain.map(x=>'<div class="spread"><a href="#insight/'+esc(x.id)+'/'+esc(v.candidate)+'?tab=overview&side='+side+'">'+esc(x.title)+'</a><small>'+ids(x.id)+' · 新计划 '+x.planned+' 通</small></div>').join('')+'</details></section>'
}
export function cards(v,m){
 return '<div class="ix-names">'+v.sides.map(s=>'<div><details><summary><b class="ix-slot '+s[0].side+'">'+s[0].side+'</b>'+esc(compact(trackName(v,s[0].k==='a'?'first':'second')))+'</summary><p>'+esc(trackName(v,s[0].k==='a'?'first':'second'))+'</p></details>'+
    '<div class="ix-route-stats">'+ratio(m['ok'+s[0].side],'完成 '+m['ok'+s[0].side].display)+
    ratio(m['failed'+s[0].side],'失败 '+m['failed'+s[0].side].count)+ratio(m['early'+s[0].side],'抢答 '+m['early'+s[0].side].count)+
    ratio(m['inputs'+s[0].side],'独立输入 '+(m['inputs'+s[0].side].total?m['inputs'+s[0].side].distinct:'未知'))+'</div></div>').join('')+'</div>'
}
export function overview(v,m,side,first){
 const id=v.job.id
 const tail=m.ceiling.total?m.ceiling:m.tail
 return scope(v,m,first)+'<div class="ix-twin">'+latency(v,m)+(waiting(v,m,side)||
   '<section class="panel ix-box">'+summary('通话风险','按原始投递去重')+'<div class="ix-grid two">'+metric(m.early)+metric(m.tail)+'</div></section>')+'</div>'+
  '<section class="panel ix-box">'+summary('实播证据','先看收音是否完整，再核对内容。指标只使用当前已读取的证据。',btn('tab:voice','核对实播','text','ear'))+
  '<div class="ix-grid">'+metric(tail,tail===m.ceiling?'接话题达到上限':'结尾待复听','触发风险提示，不直接判漏答','amber')+metric(m.boundary)+metric(m.local)+metric(m.checked,'已留人工意见','含人工待核，按需答话轮计')+'</div>'+
  '<div class="ix-under">需答轮次 '+ratio(m.judged,'人工明确可判 '+m.judged.display)+ratio(m.accepted,'人工确认有效 '+m.accepted.display)+
  ratio(m.uncertain,'待核 '+m.uncertain.display)+ratio(m.models,'仅供参考的模型判断 '+m.models.count)+
  ratio(m.verifiable,'已完成且可读双轨 '+m.verifiable.display+' 通')+'</div>'+
  info('人工分母是已核实双轨中的需答话轮。缺轨、未完成不折算为零分。人工意见、模型建议与正式验收分别保留。')+'</section>'+
  lineage(v,side)+'<div class="ix-under">'+link('report/'+id+'/all?vs='+v.candidate,'完整原报告','jobs')+
  (v.job.paired&&v.candidate==='B'&&v.job.plan.targets.length===2?link('listen/'+id,'匿名复听','ear'):'')+
  link('compare/'+id,'多路验收','check')+link('issues/'+id,'追踪问题','sets')+'</div>'
}
