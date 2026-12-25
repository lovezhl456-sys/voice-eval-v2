import {api,app,button,chip,esc,link} from '../ui.js'
import {compareText} from '../shared/transcript.js'
import {same} from '../shared/text-diff.js'
import {reviewBy} from '../shared/label-rules.js'

// 管理界面按实际通话取冻结参考。仅用于复核，盲评页、导出和被测端不调用。
export async function readRecognition(ids,rev){
 const list=[...new Set(ids.filter(Boolean))]
 const records=new Map()
 if(!app.admin)return records
 for(let i=0;i<list.length&&app.revision===rev;i+=64){
  const group=list.slice(i,i+64)
  try{
   const checked=await api('labels/recognition/review',group)
   for(const c of checked)records.set(c.id,c)
  }catch{
   for(const id of group)records.set(id,{notice:'暂时无法读取原始判据，请刷新重试'})
  }
 }
 return records
}
const percent=(edits,length)=>length?(100*edits/length).toFixed(1)+'%':'—'
const detail=c=>c.score?c.score.edits+' / '+c.score.length+' 字':'待核'
const basis=source=>Object.hasOwn(reviewBy,source)?reviewBy[source]:'来源未登记'
export function recognitionLine(c){
 if(!c)return ''
 return esc(c.notice||detail(c))+(c.notation?' · 数字写法':'')
}
export function recognitionPair(c,heard){
 if(!c)return ''
 if(!c.annotation)return `<p class="warn">${esc(c.notice)}</p>`
 const pair=compareText(c.reference,heard)
 const note=c.notice|| (c.notation?'仅数字写法不同，按原规则仍为未命中。':
  c.score?.edits>0&&pair.sensitive?'涉及数字或否定表达，请核对原声。':'')
 const source=link('labels/'+c.annotation+'/'+c.version+'~'+c.index,'参考来源 · v'+c.version+' 片段 '+(c.index+1),'ear','text')
 return `<section class="textPair asrPair">
  <div class="pairIntro">${chip(c.score?'编辑距离 '+detail(c):'暂不可判',c.score?.edits===0?'green':'amber')}${basis(c.source)}${source}</div>
  <div><small>冻结参考</small><span>${pair.left}</span></div>
  <div><small>识别终稿</small><span>${pair.right}</span></div>
  ${note?`<p class="asrNote">${esc(note)}</p>`:''}
 </section>`
}
export const recognitionFilters={
 recognition:['识别题',()=>true],
 wordDiff:['有差异',c=>c.score?.edits>0],
 sameMiss:['两版一致仍未命中'],
 notation:['仅数字写法',c=>c.notation],
 unscored:['未计入',c=>!c.score]
}
export function byRecognition(row,filter,checks){
 if(filter==='sameMiss')return [row.a,row.b].every(t=>checks.get(t?.id)?.score?.edits>0)&&
   same(row.a.result.heard,row.b.result.heard)&&checks.get(row.a.id).reference===checks.get(row.b.id).reference
 const match=recognitionFilters[filter]?.[1]
 return match&&[row.a,row.b].some(t=>t&&checks.has(t.id)&&match(checks.get(t.id)))
}
function metrics(job,slot,label,checks){
 const rows=job.rows
 const all=rows.map(r=>checks.get(r[slot]?.id)).filter(Boolean)
 const name=job.names[rows.find(row=>row[slot])?.[slot]?.target]||label
 const scores=all.map(x=>x.score).filter(Boolean)
 const sum=k=>scores.reduce((n,x)=>n+x[k],0)
 const edits=sum('edits'),count=sum('length')
 const hits=scores.filter(x=>x.edits===0).length
 return `<article><h3>${chip(label,'blue')} <span title="${esc(name)}">${esc(name)}</span></h3>
  <div><small>归一化后一致</small><b>${hits} / ${scores.length}</b></div>
  <div><small>字符错误率</small><b>${percent(edits,count)}</b></div>
  <div><small>编辑距离 / 参考字数</small><b>${edits} / ${count}</b></div>
  <div><small>未计入</small><b>${all.length-scores.length}</b></div></article>`
}
function provenance(checks){
 // 同一片段用于多个版本或多次回放时，只按生成用例时的版本统计一次。
 const refs=new Map()
 for(const c of checks.values())if(c.annotation)refs.set([c.annotation,c.version,c.index].join('/'),c.source)
 if(!refs.size)return '<p class="asrNote">参考来源暂不可用，请刷新后复核。</p>'
 const counts=new Map()
 for(const source of refs.values())counts.set(source,(counts.get(source)||0)+1)
 const parts=Array.from(counts,([k,n])=>basis(k)+' '+n+' 段')
 const warning=counts.has('assisted')?'若与预标共用识别器，请用独立参考复核。':counts.has('reference')?'原集文字也可能与实际读音不同。':''
 return `<p class="small">参考来源 · ${parts.join('、')}${warning?'。'+warning:''}</p>`
}
function speed(job,slot,label){
 const data=[]
 for(const r of job.rows){
  const events=r[slot]?.result?.events
  if(!events?.some(e=>e.type==='local.recognition'))continue
  const get=type=>Number(events.find(e=>e.type==='metric.asr'+type)?.text)
  const total=get('.total'),load=get('.load'),decode=get(''),skipped=get('.skipped')
  if([total,load,decode].every(x=>Number.isFinite(x)&&x>=0))data.push({total,load,decode,skipped})
 }
 if(!data.length)return ''
 const values=data.map(r=>r.decode).sort((a,b)=>a-b),n=values.length
 const median=(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2,p95=values[Math.ceil(n*.95)-1]
 const sum=key=>data.reduce((s,r)=>s+(r[key]||0),0)
 const series=data.some(r=>Number.isFinite(r.skipped))?' · 共跳过 '+(sum('skipped')/1000).toFixed(2)+' 秒全零静音':''
 return `<p>${esc(label)} · ${n} 通 · 解码中位 ${median} ms，P95 ${p95} ms · 处理合计 ${(sum('total')/1000).toFixed(2)} 秒，含加载 ${(sum('load')/1000).toFixed(2)} 秒${series}</p>`
}
export function recognitionTotals(job,checks){
 if(!checks.size)return ''
 const filters=Object.entries(recognitionFilters).map(([key,[name]])=>{
  const total=job.rows.filter(r=>byRecognition(r,key,checks)).length
  return total?button('filter:'+key,name+' '+total,null,'ghost'):''
 }).join('')
 const performance=speed(job,'a','A')+(job.paired?speed(job,'b',job.candidate):'')
 return `<section id="asrStats" class="panel pad">
   <div class="spread"><h2>原话识别</h2><div class="buttons" aria-label="筛选识别题">${filters}</div></div>
   ${metrics(job,'a','A',checks)}${job.paired?metrics(job,'b',job.candidate,checks):''}
   ${provenance(checks)}
   <p class="small">忽略大小写、全半角、空格和标点。按通计分，缺终稿或失败另列。字符错误率为总编辑距离除以参考总字数。按题次筛选。</p>
   ${performance?`<details class="asrSpeed"><summary>本机处理用时</summary>${performance}<p class="small">只统计有分项计时的本机识别。解码不含显式加载，处理耗时从提交选区算到收到结果，含等待。首次运行还会有初始化开销。</p></details>`:''}
 </section>`
}
