import {esc,chip,outcomes,statuses} from '../../ui.js'
import {timingView,bindTiming} from './timing.js'

let serial=0
const slot=(s,i)=>s.columns[i].slot||'ABCDE'[i]
const tone=k=>['退步','全部未过','本遍未过'].includes(k)?'red':
 ['不可判','有过有失','证据不全'].includes(k)?'amber':['每遍通过','本遍通过','修复'].includes(k)?'green':''
const mark=v=>v==null?'待核':v?'通过':'未过'
const itemLabel=(s,i)=>[s.rows[i].originalNo?'原题 '+s.rows[i].originalNo:'第 '+(i+1)+' 项',s.rows[i].title].join(' · ')
const audio=(item,text,style='')=>item?.id&&item.audio?
 '<a class="dsTake '+style+'" href="#calls/'+esc(item.id)+'">'+esc(text)+' ↗</a>':
 '<span class="dsTake '+style+'" title="没有可用录音">'+esc(text)+'</span>'

export function scopeBadge(column,decision){
 if(!column)return '原记录 · '+decision
 if(!column.small||!decision.endsWith('通过')||decision==='不通过')return decision
 return '满足所设门槛 · 小样预警'
}
const views={
 all:'全部题次',failed:'执行失败',unjudged:'行为不可判',regressed:'可判行为退步',
 fixed:'可判行为修复',difference:'原规则与新分栏不同',missing:'取消或缺测',reused:'引用原通话'
}
const match=(v,k)=>k==='all'||(k==='failed'&&v.status==='FAILED')||(k==='unjudged'&&!!v.reason)||
 (k==='regressed'&&v.change==='退步')||(k==='fixed'&&v.change==='修复')||
 (k==='difference'&&v.change!==v.original&&v.change!=='对照')||
 (k==='missing'&&['MISSING','CANCELLED'].includes(v.status))||(k==='reused'&&v.reused)
function evidence(s,idx,key){
 const column=s.columns[idx]
 const rows=column.items.flatMap((item,i)=>{
  if(!match(item,key))return []
  const name=itemLabel(s,i)+' · 第 '+s.rows[i].round+' 遍'
  const source=!item.id?'—':item.reused?'引用':'本次计划'
  return ['<tr><td>'+esc(name)+'</td><td>'+esc(statuses[item.status]||'缺测')+' · '+source+'</td>'+
   '<td>'+esc(item.original)+'</td><td>'+chip(item.change,tone(item.change))+'</td>'+
   '<td>'+esc(item.reason||outcomes[item.verdict]||'—')+'</td><td>'+
   (idx?audio(s.columns[0].items[i],'A')+' ':'')+audio(item,slot(s,idx)+' · '+mark(item.behavior))+'</td></tr>']
 })
 return '<p class="small">'+views[key]+' · '+rows.length+' / '+s.planned+' 题次。行为变化仅比较两版都已完成且能按当前口径判定的记录。</p>'+
  (rows.length?'<div class="dsScroll"><table><thead><tr><th>题目与遍次</th><th>执行与来源</th><th>原规则变化</th><th>行为变化</th><th>依据</th><th>原通话</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>':'')
}
function stability(s,idx){
 const groups=s.columns[idx].stability
 const order=['每遍通过','有过有失','全部未过','证据不全','本遍通过','本遍未过']
 return '<p class="small">按实际输入去重，同一遍有多道题时取最差结果。任一遍证据不全时保留已知失败。只有一遍时只显示该遍结果。点击遍次可复听原通话。</p>'+
  order.map(k=>{
   const items=groups.filter(g=>g.state===k)
   if(!items.length)return ''
   return '<details class="dsBucket" open><summary>'+chip(k,tone(k))+'　'+items.length+' 个独立输入</summary>'+
    items.map(g=>{
     const ids=[...new Set(g.trials.flatMap(t=>t.rows.map(i=>s.rows[i].title)))]
     return '<div class="dsGroup"><span>'+esc(ids.join('、'))+'</span><div class="dsTrials">'+g.trials.map(t=>
      t.rows.map(i=>{
       const it=s.columns[idx].items[i]
       const label='第 '+t.round+' 遍'+(t.rows.length>1?' · '+s.rows[i].title:'')+' · '+
          (it.behavior==null?it.reason:mark(it.behavior))+(it.reused?' · 引用':'')
       return audio(it,label,it.behavior==null?'dsMaybe':it.behavior?'dsYes':'dsNo')
      }).join('')).join('')+'</div></div>'
    }).join('')+'</details>'
  }).join('')
}
function card(c,i,scope){
 const count=(k,n)=>'<button type="button" data-ds-view="'+k+'">'+views[k]+' <b>'+n+'</b></button>'
 return '<article class="dsCard" data-ds-column="'+i+'"><div class="spread"><b>'+slot(scope,i)+' · '+esc(c.name)+'</b>'+
  '<small>'+c.inputs+' 个独立输入</small></div>'+
  '<p class="small">完成 '+c.completed+' · 失败 '+c.failed+' · 取消 '+c.cancelled+' · 缺测 '+c.missing+' · 未结束 '+c.pending+'　新增计划 '+(scope.planned-c.missing-c.reused)+' · 引用 '+c.reused+
  (scope.benchmarkCount?'　原题全遍完成 '+c.benchmarkDone+' / '+scope.benchmarkTotal:'')+'</p>'+
  '<div class="dsCounts">'+count('all',scope.planned)+count('failed',c.failed)+count('unjudged',c.unjudged)+
  (i?count('regressed',c.regressed+' / '+c.compared)+count('fixed',c.fixed+' / '+c.compared):'')+
  (c.reused?count('reused',c.reused):'')+'<button type="button" data-ds-view="stability">分遍稳定性 ↗</button></div>'+
  (i?'<p class="small">原规则退步 '+c.originalRegressed+' 题次 · '+(c.compared?'双方可判 '+c.compared+' 题次':'无共同可判行为，不能判为无退步')+'</p>':'')+'</article>'
}

// 大批次只在用户打开时渲染明细，不把录音和题目副本写入浏览器存储。
export function decisionPanel(scope){
 if(!scope)return ''
 const id='decision-scope-'+(++serial)
 queueMicrotask(()=>{
  const root=document.getElementById(id)
  if(!root)return
  const detail=root.querySelector('.dsDetail')
  const select=root.querySelector('[data-ds-filter]')
  let current=0
  function show(key){
   select.value=key
   root.querySelector('[data-ds-heading]').textContent=slot(scope,current)+' · '+scope.columns[current].name
   root.querySelector('[data-ds-result]').innerHTML=key==='stability'?stability(scope,current):evidence(scope,current,key)
   detail.hidden=false
  }
  root.addEventListener('click',event=>{
   const b=event.target.closest('[data-ds-view]')
   if(!b)return
   current=Number(b.closest('[data-ds-column]').dataset.dsColumn)
   show(b.dataset.dsView)
   select.focus({preventScroll:true})
   detail.scrollIntoView({block:'nearest'})
  })
  select.onchange=()=>show(select.value)
  root.querySelector('[data-ds-close]').onclick=()=>{
   detail.hidden=true
   root.querySelector('[data-ds-column="'+current+'"] button')?.focus()
  }
  bindTiming(root,scope)
 })
 const {sampleCount,planned,small,benchmarkCount,benchmarkTotal,columns}=scope
 return '<section class="dsPanel" id="'+id+'" aria-label="样本范围与判定依据">'+
  '<div class="spread"><h3>样本范围与判定依据</h3>'+chip(sampleCount+' 题 · 每版对照范围 '+planned+' 题次','blue')+'</div>'+
  '<p class="small">'+(small?'<strong class="dsWarn">小样预警</strong>　':'')+
   '固定基准覆盖 '+benchmarkCount+' / '+benchmarkTotal+' 题。'+
   (scope.comparable?'':'采集条件有差异，仅供观察。')+
   '独立输入按实际投递条件去重。引用标识单列，已计入相应执行状态。'+
   (scope.timingOnly?'当前仅按时序判断。':'内容缺证时不按回答正确处理。')+'分栏不改变原门槛或验收结论。</p>'+
  '<div class="dsCards">'+columns.map((c,i)=>card(c,i,scope)).join('')+'</div>'+
  '<section class="dsDetail" hidden><div class="spread"><b data-ds-heading></b><div class="buttons"><select data-ds-filter aria-label="查看判定依据">'+
  Object.entries({...views,stability:'分遍稳定性'}).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+
  '</select><button type="button" data-ds-close>收起</button></div></div><div data-ds-result></div></section>'+timingView(scope)+'</section>'
}
