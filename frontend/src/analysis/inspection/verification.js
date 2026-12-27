import {app,link,esc,chip,statuses} from '../../ui.js'
import {holdoutNote} from '../../shared/holdout.js'
import {btn,ratio,summary,ids,option,info,ms,status,timeLink,callBtn,compact,trackName} from './format.js'
import {lane,slot} from './range/selection.js'
import {baselineChoices,firstComplete,related,transitions} from './compare.js'

export const batchLabel=j=>(j.moment||'').slice(0,10)+' · '+j.title+' · '+(statuses[j.status]||j.status)+' · '+ids(j.id)
export function options(v){
 if(v.job.plan.basis)return []
 return baselineChoices(v.history,v.job.id).filter(row=>row.targets.length===v.job.plan.targets.length)
}

// 只自动选取同一输入家族中，首次已实测齐全且未发生重复投递的报告。
export async function reference(v,chosen,fetchHistory){
 const list=options(v)
 if(!list.length&&!chosen)return {}
 const seen=new Set(),all=v.history.batches
 const selected=chosen&&list.find(b=>b.id===chosen)
 if(chosen&&!selected)throw Error('基线不在同题、同线路、同判据的较早批次内')
 for(const j of selected?[selected]:list){
  if(seen.has(j.id))continue
  const family=related(all,j.id)
  family.forEach(x=>seen.add(x.id))
  const history=await fetchHistory(j.id)
  const first=firstComplete(history,v.job.id,list.filter(x=>family.some(p=>p.id===x.id)))
  const id=selected?.id||first
  if(id)return {id,history,firstPass:id===first}
  if(seen.size>=12)break
 }
 return {}
}
export function coverage(ctx){
 const {view:v,prior:base}=ctx
 if(!base)return ctx.referenceNote?info(ctx.referenceNote,'warn')+btn('rebase','重新匹配较早基线'):''
 const r=ctx.m['covered'+slot(ctx)].comparison
 if(!r.issues.length)return ''
 const hint=r.blocks.length?'整体修复率暂不计算。'+r.blocks.slice(0,3).join('，')+'。':'可逐题核对变化。'
 return '<section class="ix-notice"><div><strong>'+slot(ctx)+' 版原抢答新采覆盖 '+r.covered.length+' / '+r.issues.length+'</strong><p>'+esc(hint)+'</p></div>'+btn('tab:verify','核对原错题','secondary','arrow')+'</section>'
}
function fingerprint(v){
 const id=v.job.id,p=v.job.plan
 return '<div class="ix-fingerprint"><div><a href="#report/'+esc(id)+'/all?vs='+esc(v.candidate)+'">'+esc(v.job.title)+'</a><small>'+esc(v.job.status)+' · '+esc(id)+'</small></div>'+
   v.sides.map(a=>'<div><b>'+a[0].side+'</b> '+esc(trackName(v,a[0].k==='a'?'first':'second'))+'<small>目标版本 '+esc(a[0].run?.target)+'</small></div>').join('')+
   '<small>线路 '+esc(p.mode)+' · 规则 '+esc(p.rules)+' · '+p.repeats+' 遍</small><small>线路摘要 '+esc(p.routeHash)+'</small><small>计划摘要 '+esc(p.signature)+'</small></div>'
}
const watch=c=>!c?'无对应题':status(c)+(c.run?.result?timeLink(c):'')+
 '<small>'+esc((c.reused?'引用 · ':'')+(c.run?.id||'无投递'))+'</small>'
function progress(report,filter){
 const all=transitions(report)
 const states=[...new Set(all.map(r=>r.state))]
 const rows=filter?all.filter(r=>r.state===filter):all
 return '<section class="panel ix-box">'+summary('逐项问题跟踪','执行按原记录，抢答和迟答按原判。内容与实播截尾只采纳人工判断，缺少同版要点时保留待核。')+
  '<div class="ix-under">'+btn('life:','全部 '+all.length,!filter?'selected':'ghost')+
  states.map(k=>btn('life:'+k,k+' '+all.filter(r=>r.state===k).length,k===filter?'selected':'ghost')).join('')+'</div>'+
  (rows.length?'<div class="ix-table"><table><thead><tr><th>题次</th><th>问题</th><th>当前证据</th><th>基线</th><th>本次</th></tr></thead><tbody>'+
   rows.map(({row:{from,to},name,state,turn})=>{
    const c=from||to
    return '<tr data-row-key="'+esc([from?.run?.id,to?.run?.id,name,turn].join(':'))+'"><td>第 '+c.n+' 题 · 第 '+c.item.row.round+' 遍'+(turn?' · 第 '+turn+' 轮':'')+'</td><td>'+esc(name)+'</td><td>'+
     chip(state,['仍存在','新发现'].includes(state)?'red':state==='本题已恢复'?'green':'')+'</td><td>'+
     (from?.run?.result?btn('prior:'+from.n+'-'+from.k+':'+(turn||1),'原始记录','text','ear'):'无记录')+'</td><td>'+
     (to?.run?.result?callBtn(to,'本次记录',turn||1):'未采到')+'</td></tr>'
   }).join('')+'</tbody></table></div>':info('暂无此类问题。只有新投递和同一核对要求的证据才能判断变化。'))+
   info('同题恢复只说明该题本次未复现。批次未完成、对照不一致或证据缺失时，不能据此放行。')+'</section>'
}
export function verification(ctx){
 const {view:v,prior:base}=ctx
 const list=options(v)
 const source=base||v
 const chosen=lane(ctx),side=slot(ctx)
 const help='以同一用例版本、原声、遍次、线路与原判规则匹配。首选未重试的首轮汇总。只有新的投递才算覆盖。'
 const checked=['checked','judged','accepted','uncertain'].map(key=>{
  const metric=ctx.m[key+side]
  return ratio(metric,metric.title+' '+metric.display)
 }).join('')
 const human='<div class="ix-under">'+checked+'</div>'+info('仅统计检查侧可核双轨中的需答轮次。人工待核既有意见，也仍需复核。未读到需答轮次时显示「—」。')
 const header='<section class="panel ix-box">'+summary('跨版本验证',help,app.trends?link('issues/'+v.job.id,'问题追踪','sets','text'):'')+
  '<div class="ix-fields"><label>选择较早基线<select id="ixPrior">'+(!base?option('','请选择基线',''):'')+
  list.map(b=>option(b.id,batchLabel(b),base?.job.id)).join('')+'</select></label>'+
  '<label>检查哪一侧<select id="ixLaneVersion">'+v.sides.map(a=>option(a[0].k,a[0].side+' 版',chosen)).join('')+'</select></label></div>'+
  (ctx.referenceNote?info(ctx.referenceNote,'warn')+btn('rebase','重新匹配较早基线'):'')+
  (base?info((base.firstPass?'本次基线的每题、每遍、每路均有一次原始投递。':'手选基线。包含同版补测或来源待核时，仅供查证。')):'')+
  '<details class="ix-details"><summary>实际变更及原始版本记录</summary>'+(base?fingerprint(base):'')+fingerprint(v)+'</details>'+human+'</section>'
 const templates='<section class="panel ix-box">'+summary('复用回归范围','创建草稿后仍需指定新版本并按原流程确认。仅原报告、人工意见或同版重试都不能自动关闭问题。')+
   '<div class="ix-under">'+btn('template:focus','重点复测','secondary','repeat')+btn('template:regular','日常检查')+btn('template:all','同批完整对照')+
   (app.regressionEnabled&&['COMPLETED','PARTIAL'].includes(source.job.status)?link('regression/new/job~'+source.job.id+'~'+side,'新建回归计划','repeat','text'):'')+
   link('sets','维护回归集','sets','text')+'</div>'+holdoutNote(v.job.cohort)+'</section>'
 if(!base)return header+info(list.length?'可从较早批次手选一份基线，核对变化。':'暂时没有同路、同题集、同遍数、同判据且独立采集的较早批次。首轮不宣称有提升。')+(ctx.referenceNote?'':templates)
 const r=ctx.m['covered'+side].comparison
 const named=chosen==='a'?'first':'second'
 const states=[['issues','历史抢答',r.issues],['uncovered','原抢答未覆盖',r.issues.filter(x=>!x.fresh)],['fixed','原抢答转按时',r.fixed],['review','新采待核或失败',r.covered.filter(x=>!x.valid)],['valid','共同可判',r.rows.filter(x=>x.valid)],['failure','执行失败',r.rows.filter(x=>x.to?.failed||x.from?.failed)],['fresh','全批新采',r.rows.filter(x=>x.fresh)],['newly','新增抢答',r.newly],['untested','缺测或引用',r.rows.filter(x=>!x.fresh)],['all','全部',r.rows]]
 const current=ctx.change?states.find(x=>x[0]===ctx.change)||['','',[]]:r.issues.length?states[0]:states.at(-1)
 const failures=r.rows.filter(x=>x.to?.failed).length,priorFailed=r.rows.filter(x=>x.from?.failed).length
 const title=side+' 版原抢答覆盖 '+(r.issues.length?r.covered.length+' / '+r.issues.length:'— · 基线无抢答')
 const evidence=[['covered','新投递覆盖'],['assessed','新采且可判'],['repaired','原抢答转按时']]
 const audit='<div class="ix-checks">'+evidence.map(([k,name])=>{
  const metric=ctx.m[k+side]
  return '<div>'+ratio(metric,name+'　'+metric.display)+'<meter min="0" max="'+Math.max(1,metric.total)+'" value="'+metric.count+'" aria-label="'+name+'"></meter></div>'
 }).join('')+'</div>'+info('三个数字都以原抢答题次为分母，点数字核对新旧投递。新投递可能执行失败，转按时只描述原判。未执行的题不计入失败。')
 const gates=r.blocks.length?info('不计算整体修复率。'+r.blocks.join('，')+'。','warn'):
  info(r.issues.length?'满足原始时序的比较条件，按时恢复 '+r.fixed.length+' / '+r.issues.length+'。仍需独立确认回答内容和漏答。':'基线未检出抢答，不能计算抢答修复率。')
 return header+'<section class="panel ix-box">'+summary(title,side+' 版 · '+compact(trackName(base,named))+' → '+compact(trackName(v,named)),link('insight/'+base.job.id+'/'+base.candidate+'?tab=overview&side='+chosen,'查基线','jobs','text'))+
  audit+gates+'<div class="ix-lineage">'+[['原抢答未覆盖',(r.issues.length-r.covered.length)+' 题次','uncovered'],['新增抢答',r.newly.length+' 题次','newly'],
   ['执行失败 · 基线与本次',priorFailed+' 通 · '+failures+' 通','failure'],['共同可判时序',r.rows.filter(x=>x.valid).length+' / '+r.rows.length,'valid']].map(([title,value,k])=>'<button data-ix="change:'+k+'"><small>'+title+'</small><strong>'+value+'</strong></button>').join('')+'</div>'+
   '<p>同题、同轮且核对要点版本一致的人工有效回答 '+r.timing.n+' 对。'+(r.timing.n?'有效内容 P95 为 '+ms(r.timing.before)+' → '+ms(r.timing.after)+'。':'证据不足，暂不计算有效延迟变化。')+'</p>'+
   '<div class="ix-under">'+states.map(([key,name,rows])=>btn('change:'+key,name+' '+rows.length,key===current[0]?'selected':'ghost')).join('')+'</div>'+
   '<div class="ix-table"><table><thead><tr><th>题次</th><th>基线原判</th><th>本次原判</th><th>核实进度</th></tr></thead><tbody>'+
   current[2].map(x=>{
    const c=x.to||x.from
    return '<tr data-row-key="'+esc([x.from?.run?.id,x.to?.run?.id].join(':'))+'"><td><b>第 '+c.n+' 题 · 第 '+c.item.row.round+' 遍</b><small>'+esc(c.item.row.title)+'</small></td><td>'+watch(x.from)+
     (x.from?.run?.result?btn('prior:'+x.from.n+'-'+chosen,'基线复听','text','ear'):'')+'</td><td>'+watch(x.to)+
     (x.to?.run?.result?callBtn(x.to):'')+'</td><td>'+chip(x.status,['新增抢答','仍抢答','仍执行失败','新增执行失败'].includes(x.status)?'red':x.status==='抢答转按时'?'green':'')+
     x.pairs.map(p=>'<small>第 '+p.turn+' 轮 '+ms(p.a)+' → '+ms(p.b)+'</small>').join('')+'</td></tr>'
   }).join('')+'</tbody></table></div>'+(current[2].length?'':info('此范围暂无题次。')+btn('change:all','查看全部题次','ghost'))+'</section>'+progress(r,ctx.life)+templates
}
