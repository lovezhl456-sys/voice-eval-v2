import {esc,link,chip} from '../../ui.js'
import {phaseStats} from './events.js'

const phases={setup:'设置至就绪',asr:'识别请求',llm:'生成请求',tts:'合成请求',wav:'整段请求',playback:'首包至有声'}
const time=n=>n==null?'—':Number(n.toFixed(2))+' ms'
const quantile=(arr,q)=>{
 if(!arr.length)return null
 const i=q*(arr.length-1),lo=Math.floor(i),hi=Math.ceil(i)
 return arr[lo].value+(arr[hi].value-arr[lo].value)*(i-lo)
}
function collect(r,key){
 const recordings=r.rows.flatMap((x,i)=>x[key]?[{...x[key],i,title:x.title,round:x.round}]:[])
 const calls=[...new Map(recordings.filter(t=>t.status==='DONE'&&t.result).map(t=>[t.id,t])).values()]
 const groups=calls.map(t=>({t,stats:phaseStats(t.result)}))
 return Object.keys(phases).map(k=>{
  const rows=groups.flatMap(({t,stats})=>stats[k].map(sample=>({t,...sample}))).sort((a,b)=>a.value-b.value)
  return {k,slot:key==='a'?'A':r.candidate,n:calls.length,count:new Set(rows.map(x=>x.t.id)).size,
   rows,p50:quantile(rows,.5),p95:quantile(rows,.95)}
 })
}

function detailRows(rows){
 return rows.map(({t,turn,span,ms,value})=>{
   const route='trace/'+t.id+'/'+(turn||1)+(ms!=null?'?ms='+ms:'')
   return `<tr><td>${link(route,t.title,null,'text')}</td><td>第 ${t.round} 遍</td><td>${turn?'第 '+turn+' 段':'—'}</td><td>${span?'请求 '+span:'—'}</td><td>${time(value)}</td></tr>`
  }).reverse().join('')
}

export function mountDistribution(section,r){
 const groups=collect(r,'a').concat(r.paired?collect(r,'b'):[])
 const known=groups.filter(x=>x.rows.length)
 const missing=Object.keys(phases).filter(k=>!known.some(x=>x.k===k)).map(k=>phases[k])
 const body=known.map(({slot,k,rows,p50,p95,count,n})=>{
  return `<details class="traceStat"><summary>${chip(slot,'blue')} <b>${phases[k]}</b> <span>覆盖 ${count} / ${n} 通 · ${rows.length} 次</span> <span>P50　${time(p50)}</span><span>P95　${time(p95)}</span></summary>
   <div class="table-wrap"><table><thead><tr><th>慢样本优先 · 打开时间轴</th><th>遍次</th><th>输入</th><th>请求</th><th>耗时</th></tr></thead><tbody></tbody></table></div></details>`
 }).join('')
 section.insertAdjacentHTML('beforeend',`<section class="traceDistribution"><h3>组件耗时与覆盖</h3>
 <p class="small">按本版执行完成的原通话去重。分位数按有效请求逐次计算，仅描述各自样本，不作配对比较。整次请求包含等待和响应读取。首包至有声只取同一回答代次，排除已撤回的输出。</p>
 ${body}${missing.length?'<p class="small">本批没有可核对的原始耗时　'+esc(missing.join('、'))+'。未测项不填零。</p>':''}</section>`)
 // 每个阶段的慢样本清单只在首次展开时创建，收起后保留当前滚动位置。
 section.querySelectorAll('.traceStat').forEach((panel,i)=>{
  panel.ontoggle=()=>{
   if(!panel.open)return
   panel.ontoggle=null
   panel.querySelector('tbody').innerHTML=detailRows(known[i].rows)
  }
 })
}
