import {btn,code,choose,title,field,esc,badge,label,idText,stamp,sec,flowOptions,boxList,note} from '../common.js'
import {backToSource,openTab,persist,rename} from '../../workspace/index.js'
import {showDetail,coverage} from './detail.js'
import {rowTiming} from './timing.js'
import {keepControl} from '../../workspace/view.js'
import {follow,saveDownload} from './live.js'
const choices=(all,values)=>Object.fromEntries([['',all],...values.split(' ').map(k=>[k,label(k)])])
const range=(ms)=>ms?stamp(ms).slice(5):'—'
const percent=(n,d)=>d?Math.round(n*100/d)+'%':'—'
const stats=t=>'<div class="panel p-stats">'+[
 ['all','确认发起',t.dialed,'在途 '+t.active+' · 待核 '+t.unknown],['connected','成功应答',t.connected,percent(t.connected,t.dialed)+' / 已发起'],
 ['complete','完整送帧',t.complete,percent(t.complete,t.mediaEnded)+' / 媒体终态'],['attention','需关注',t.attention,'含部分录音']
 ].map(([k,label,n,sub])=>'<button data-p="stat:'+k+'"><span>'+label+'</span><b>'+n+'</b><small>'+sub+'</small></button>').join('')+'</div>'

export async function records(ctx){
 const {body,data}=ctx
 let filters=data.filters??={},preview,page
 const [targets,versions]=await Promise.all([ctx.read('targets'),ctx.read('flows')])
 if(!ctx.alive())return
 delete data.stack
 data.players??={}
 const flowMap=flowOptions(versions);flowMap['']='全部流程版本'
 body.innerHTML=title('通话记录','按拨出时点倒序。点击记录同屏复听，新页打开可逐通对照。',btn('export','脱敏下载','secondary')+btn('refresh','刷新','secondary','repeat'))+
 '<div class="p-note amber" data-connection-status role="status" hidden></div><div data-totals></div><div class="p-split"><section class="panel"><form class="p-filter">'+
 '<div class="p-row"><input aria-label="搜索通话" name="q" type="search" placeholder="通话号或短号、系统、IP、分机、流程" value="'+esc(filters.q)+'">'+
 choose('result','',choices('呼叫结果','COMPLETED BUSY REJECTED AUTH_REQUIRED TIMEOUT NEGOTIATION_FAILED CANCELLED STOPPED REMOTE_ENDED MEDIA_ERROR LATE INTERRUPTED UNKNOWN DIALING RINGING ANSWERED MEDIA CLOSING'),filters.result)+
 '<button type="submit" class="primary">查询</button>'+btn('filters','筛选','secondary')+'</div>'+
 '<div data-more class="p-three" '+(data.more?'':'hidden')+'>'+
 choose('targetId','系统',Object.fromEntries([['','全部系统'],...targets.map(({target:t})=>[t.id,t.name+' · '+idText(t.id)])]),filters.targetId)+
 choose('flow','流程版本',flowMap,filters.flowId?filters.flowId+'/'+filters.flowRevision:'')+
 choose('kind','触发方式',choices('全部方式','NOW AT INTERVAL TIMES'),filters.kind)+
 field('ip','历史 IP',filters.ip)+field('port','端口',filters.port,'type="number" min="1" max="65535"')+field('ext','分机',filters.ext)+
 field('uri','完整 URI',filters.uri)+field('planId','计划号',filters.planId)+field('requestId','请求号',filters.requestId)+
 field('start','开始日期（北京时间）',filters.start,'type="date"')+field('end','结束日期（含）',filters.end,'type="date"')+
 choose('codec','编码',{'':'全部编码',PCMA:'PCMA',PCMU:'PCMU'},filters.codec)+
 choose('delivery','主叫流程',choices('全部状态','PLAYING COMPLETE LATE PARTIAL STOPPED NOT_STARTED UNKNOWN'),filters.delivery)+
 choose('observation','对端观测',choices('全部表现','VOICE OVERLAP SILENT PARTIAL_SILENT NO_RTP UNTRUSTED UNDECODABLE UNKNOWN'),filters.observation)+
 choose('recording','录音',choices('全部录音','READY PARTIAL NONE FAILED PENDING'),filters.recording)+
 choose('hasAudio','可回听性',{'':'不限','1':'有实录','0':'无实录或保存失败'},filters.hasAudio||'')+'</div></form>'+
 '<div data-tags></div><div class="p-note amber" data-outside role="status" hidden></div><div data-data></div><div class="p-pager spread"></div></section>'+
 '<section class="panel pad p-detail" data-detail></section></div>'
 const form=body.querySelector('form'),box=body.querySelector('[data-data]'),host=body.querySelector('[data-detail]')
 const pager=body.querySelector('.p-pager'),tags=body.querySelector('[data-tags]')
 if(data.edit)for(const [k,v] of Object.entries(data.edit)){
  const field=form.elements.namedItem(k)
  if(field)field.value=v
 }
 form.oninput=form.onchange=()=>{data.edit=Object.fromEntries(new FormData(form));persist()}
 const scope=({applied=filters,overlay=data.lateScope,upper=data.upper}={})=>{
  const {start,end,...q}=applied
  if(start)q.from=Date.parse(start+'T00:00:00+08:00')
  if(end)q.until=Date.parse(end+'T00:00:00+08:00')+86400000
  if(upper!=null)q.upper=upper
  if(overlay)q.lateOnly='1'
  return q
 }
 const outside=body.querySelector('[data-outside]')
 function notice(text=''){
  outside.hidden=!text
  outside.textContent=text
 }
 function list(prior){
  if(!prior||JSON.stringify(prior.totals)!==JSON.stringify(page.totals))
   body.querySelector('[data-totals]').innerHTML=stats(page.totals)
  const items=page.rows
  const pos=page.offset
  if(!prior||[prior.offset,prior.totals.total,!!prior.next,!!prior.previous].join()!==[pos,page.totals.total,!!page.next,!!page.previous].join())pager.innerHTML='<small>'+(items.length?pos+1:0)+'–'+(pos+items.length)+' / '+page.totals.total+' 通</small><div class="buttons">'+
   btn('prev','上一页','ghost','',page.previous?'':'disabled')+btn('next','下一页','ghost','',page.next?'':'disabled')+'</div>'
  const applied=Object.keys(filters).filter(k=>k!=='flowRevision')
  const multiple=/^[0-9a-f]{6,8}$/i.test(filters.q||'')&&page.totals.total>1
  if(!prior||prior.scope!==page.scope||prior.newer!==page.newer||prior.totals.total!==page.totals.total)tags.innerHTML='<span data-new '+(page.newer?'':'hidden')+'>'+btn('refresh','有新记录，刷新查看','text')+'</span>'+
   (multiple?note('短号匹配到 '+page.totals.total+' 通，请在任务快照中核对完整通话号。'):'')+
   (applied.length?'<div class="p-applied">'+
    (filters.attention?btn('late','本机时序越限','text','','aria-pressed="'+!!data.lateScope+'"'):'')+
    applied.map(k=>'<small>'+esc(k==='attention'?'需关注':k==='hasAudio'?(filters[k]==='1'?'有实录':'无实录或保存失败'):k==='connected'?'成功应答':k==='flowId'?flowMap[filters.flowId+'/'+filters.flowRevision]||filters[k]:label(filters[k]))+'</small>').join('')+btn('clear','清空筛选','text')+'</div>':'')
  if(prior&&prior.scope===page.scope&&JSON.stringify(prior.rows)===JSON.stringify(items))return
  const table=box.querySelector('[data-scroll]')
  const top=table?.scrollTop||0,left=table?.scrollLeft||0
  box.innerHTML=items.length?boxList(['拨出时间 ↓','被测系统 / 流程','呼叫 / 主叫','对端 / 录音'],items.map(c=>
   '<tr data-id="'+c.id+'"><td>'+btn('pick:'+c.id,range(c.dialMs||c.startedMs).slice(6),'text')+'<small>'+range(c.startedMs).slice(0,5)+' · '+(multiple?idText(c.id)+'…'+c.id.slice(-4):idText(c.id).slice(0,6))+'</small></td>'+
   '<td title="'+esc(c.uri)+'"><b>'+esc(c.name)+'</b><small>'+esc(c.title)+' · v'+c.flowRevision+'</small><small>'+label(c.kind)+' · '+sec(c.sent*20)+'</small></td>'+
   '<td>'+badge(c.result)+(c.delivery==='LATE'?rowTiming(c):'<small>'+label(c.delivery)+'</small>')+'</td><td>'+badge(c.observation)+coverage(c)+'<small>'+label(c.recording)+'</small></td></tr>').join(''),'p-calls'):
   '<div class="p-empty"><h2>'+(applied.length?'没有符合条件的通话':'还没有拨测记录')+'</h2><p>未拨出的时点保留在执行监测和计划日志里。</p>'+
   (applied.length?btn('clear','重置条件'):btn('go:probeTargets','登记拨测地址','secondary','target')+btn('go:probeFlows','编排固定流程','text','wave'))+'</div>'
  const next=box.querySelector('[data-scroll]')
  if(next&&prior&&prior.offset===page.offset){next.scrollTop=top;next.scrollLeft=left}
 }
 function highlight(id){
  box.querySelectorAll('tr[data-id]').forEach(row=>row.setAttribute('aria-selected',String(row.dataset.id===id)))
 }
 function select(id){
  keepControl(body,()=>{
   preview?.release()
   data.selected=id;data.players[id]??={};highlight(id)
   preview=showDetail(ctx,host,id,data.players[id],false,()=>feed.sync(true))
  })
  const created=preview
  persist()
  return created.ready.then(()=>{
   if(!ctx.alive()||preview!==created||created.known()==null)return
   const row=page.rows.find(r=>r.id===id)
   if(row&&created.known()!==row.updatedMs)return feed.sync(true)
  })
 }
 async function apply(next,detail,locate,automatic,restore){
  const prior=page
  page=next;data.upper=page.upper;data.offset=page.offset
  const removed=locate&&!page.rows.some(c=>c.id===locate)
  const index=Math.max(0,restore?.position??prior?.rows.findIndex(r=>r.id===data.selected)??data.position??0)
  const selected=page.rows.find(c=>c.id===(restore?.selected||data.selected))||page.rows[Math.min(removed?index:0,page.rows.length-1)]
  if(!automatic||!removed&&locate&&prior&&!prior.rows.some(c=>c.id===locate))notice()
  if(removed)notice('通话 '+idText(locate)+' 已不在当前筛选范围，统计和下载已同步。')
  keepControl(body,()=>list(prior))
  if(removed&&automatic&&preview?.playing()&&detail?.call.id===locate){
   await preview.update(detail)
   if(!ctx.alive()||data.selected!==locate||page!==next)return
  }
  if(removed&&automatic&&preview?.playing()){
   notice('通话 '+idText(locate)+' 已移出筛选范围，当前回听保留。此通不计入列表和下载。')
   highlight(null)
  }else if(!selected){
   preview?.release();preview=null;delete data.selected
   host.innerHTML='<div class="p-empty"><h2>通话详情</h2><p>查询后选择一通，查看双轨、逐句时间点和信令。</p></div>'
  }else{
   data.position=page.rows.indexOf(selected)
   if(!preview||selected.id!==data.selected)await select(selected.id)
   else {
    highlight(selected.id)
    if(detail&&detail.call.id===selected.id)await preview.update(detail)
   }
  }
  persist()
 }
 function known(){
  // 行移出后只在原声仍在播放时保留独立详情。暂停或播完后重新定位到可见行。
  if(data.selected&&!preview?.playing()&&!page?.rows.some(r=>r.id===data.selected))return null
  return preview?.known()
 }
 const feed=follow(ctx,{scope,apply,page:()=>page,known,commit:({applied,overlay})=>{
  filters=data.filters=applied
  data.lateScope=overlay
 }})
 // 普通翻页、刷新和重新进入工作页签保留叠加范围。显式应用条件才替换原查询。
 const query=(restart=false,cursor='',locate='',next=filters)=>feed.query(restart,cursor,locate,{
  applied:next,overlay:next===filters?data.lateScope:null
 })
 function pick(id){
  if(!page?.rows.some(row=>row.id===id))return
  feed.invalidate();notice()
  data.position=page.rows.findIndex(row=>row.id===id)
  return select(id)
 }
 box.onclick=e=>{
  const row=e.target.closest('tr[data-id]')
  if(row&&!e.target.closest('button'))ctx.run(()=>pick(row.dataset.id))
 }
 function formFilters(){
  const {flow,...next}=Object.fromEntries([...new FormData(form)].filter(([,v])=>v.trim()))
  if(flow)[next.flowId,next.flowRevision]=flow.split('/')
  if(filters.attention)next.attention='1'
  if(next.start&&next.end&&next.end<next.start)throw Error('结束日期不得早于开始日期')
  return next
 }
 form.onsubmit=e=>{e.preventDefault();ctx.run(()=>query(true,'','',formFilters()))}
 function clear(){
  for(const el of form.elements)if(el.name)el.value=''
  delete data.edit
 }
 ctx.action=async(a,arg)=>{
  if(a==='pick')return pick(arg)
  if(a==='filters'){body.querySelector('[data-more]').hidden=!(data.more=!data.more);return}
  if(a==='late'){
   // 快捷开关只缩小已提交范围，独立保存进入前的定位，不读写表单或草稿。
   const restore=data.lateScope
   const {selected,position,offset,upper}=data
   if(restore)return feed.query(false,'',restore.selected,{
    applied:filters,overlay:null,upper:restore.upper,restore
   })
   return feed.query(false,'','',{applied:filters,overlay:{selected,position,offset,upper}})
  }
  if(a==='stat'&&arg==='attention')return query(false,'',data.selected,{...filters,attention:'1'})
  if(a==='stat'||a==='clear'){
   clear()
   const next={}
   if(arg==='connected')next.connected='1'
   if(arg==='complete'){next.delivery='COMPLETE';form.elements.delivery.value='COMPLETE'}
   return query(true,'','',next)
  }
  if(a==='refresh')return query(true,'',data.selected)
  if(a==='next'&&page.next)return query(false,page.next)
  if(a==='prev'&&page.previous)return query(false,page.previous)
  if(a==='export'){
   const download=await feed.sync(true,true)
   if(download&&ctx.alive())saveDownload(download)
   return
  }
  return preview?.action(a,arg)
 }
 ctx.cleanup(()=>preview?.release())
 await query(false,'',data.selected)
}
export async function detail(ctx){
 if(!ctx.id)throw Error('请从记录中选择一通')
 rename('通话 '+idText(ctx.id))
 ctx.body.innerHTML='<div class="buttons p-back">'+btn('back','返回原列表','ghost','back')+'</div><section class="p-detail p-full panel pad"></section>'
 const preview=showDetail(ctx,ctx.body.querySelector('.p-detail'),ctx.id,ctx.data.player??={},true)
 ctx.cleanup(preview.release)
 await preview.ready
 ctx.action=(key,arg)=>key==='back'?backToSource():preview.action(key,arg)
}
