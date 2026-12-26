import {api,dialog,modal,esc,go} from '../../ui.js'
import {download} from '../../shared/export.js'
import {group,parts,refresh,unique,exportRows,route} from './data.js'
import {qualityTable,stats} from './quality.js'
import {performanceTable} from './performance.js'

// 单批只读扫描，按服务上限分块。关闭弹窗、切换批次、重试都会令旧请求失效。
export async function batchReview(desk,match,condition){
 const {job,slot}=desk
 dialog('跨页只读汇总','<section id="ansBatchReview"><p class="small">'+esc(condition)+
  ' · 按本次逐页读取的复核记录统计，不能代替冻结验收。不会启动转写、拨测或修改记录。</p>'+
  '<p data-read role="status"></p><div data-results></div></section>','ansSummaryDialog')
 const host=modal.querySelector('#ansBatchReview'),status=host.querySelector('[data-read]'),out=host.querySelector('[data-results]')
 let request=0
 const total=job.rows.length
 async function read(){
  const seq=++request
  const live=()=>seq===request&&desk.alive()&&modal.open&&host.isConnected
  out.replaceChildren()
  let count=0
  const selected=[]
  try{
   for(let start=0;start<total&&live();start+=60){
    status.textContent='已扫描 '+count+' / '+total+' 题次 · 读取中，尚未汇总'
    const rows=job.rows.slice(start,start+60)
    const ids=[...new Set(rows.flatMap(r=>[r.a?.id,r.b?.id]).filter(Boolean))]
    const scans=(await parts(ids,24,p=>api('answers/scan',p),live)).flat()
    if(!live())return
    const pairs=group({...job,rows},slot,scans)
    for(const p of pairs)p.n+=start
    const calls=pairs.flatMap(p=>p.versions)
    await refresh(calls,live)
    if(!live())return
    selected.push(...calls.filter(match));count+=rows.length
   }
   if(!live())return
   const all=unique(selected),sides=['A',slot].filter(k=>all.some(v=>v.side===k))
   const summary=stats(all)
   status.textContent='全批已扫描 '+count+' / '+total+' 题次 · 筛选命中 '+new Set(selected.map(v=>v.pair.n)).size+' 题次 · 按原通话去重 '+all.length+' 通'
   if(!all.length){out.textContent='全批没有符合当前条件的通话。关闭后可调整筛选。';return}
   const subsets=[]
   const open=(items,label)=>{
    if(!items.length)return esc(label)
    const i=subsets.push(items)-1
    return '<button type="button" class="text" data-batch-subset="'+i+'">'+esc(label)+'</button>'
   }
   out.innerHTML='<p>需答 '+summary.n+' 通 · 内容待核 '+summary.pending+' 通 · 已人工复核 '+summary.human+' 通</p>'+
    qualityTable(all,sides,open)+performanceTable(all,sides,open)+
    '<div class="buttons"><button type="button" data-save>导出跨页脱敏表</button></div>'+
    '<details><summary>定位命中项 · 进入后仅显示该题所在页</summary><div class="buttons">'+
    all.map((v,i)=>'<button type="button" class="text" data-find="'+i+'">#'+v.pair.n+' · '+v.side+'</button>').join('')+'</div></details>'
   out.querySelector('[data-save]').onclick=()=>download('回答复核-跨页-'+all.length+'通',exportRows(all),true)
   const details=out.querySelector('details'),links=details.querySelectorAll('[data-find]')
   for(const b of out.querySelectorAll('[data-batch-subset]'))b.onclick=()=>{
    const picked=new Set(subsets[Number(b.dataset.batchSubset)])
    for(const link of links)link.hidden=!picked.has(all[Number(link.dataset.find)])
    details.open=true;details.scrollIntoView({block:'nearest'})
    details.querySelector('summary').textContent='本项命中 '+picked.size+' 通 · 点下方题号定位'
   }
   for(const b of links)b.onclick=()=>{
    const item=all[+b.dataset.find]
    modal.close()
    go(route(job.id,slot,item.id)+'~~all')
   }
  }catch(err){
   if(!live())return
   status.textContent='已扫描 '+count+' / '+total+' 题次，未完成，不显示全批统计。'+err.message
   out.innerHTML='<button type="button">重试跨页汇总</button>'
   out.firstChild.onclick=read
  }
 }
 await read()
}
