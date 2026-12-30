import {btn,code,choose,title,field,esc,badge,label,idText,stamp,sec,flowOptions,boxList,note} from '../common.js'
import {backToSource,openTab,persist,rename} from '../../workspace/index.js'
import {showDetail} from './detail.js'
const choices=(all,values)=>Object.fromEntries([['',all],...values.split(' ').map(k=>[k,label(k)])])
const range=(ms)=>ms?stamp(ms).slice(5):'—'
const percent=(n,d)=>d?Math.round(n*100/d)+'%':'—'
const stats=t=>'<div class="panel p-stats">'+[
 ['all','确认发起',t.dialed,'在途 '+t.active+' · 待核 '+t.unknown],['connected','成功应答',t.connected,percent(t.connected,t.dialed)+' / 已发起'],
 ['complete','完整送帧',t.complete,percent(t.complete,t.mediaEnded)+' / 媒体终态'],['attention','需关注',t.attention,'含部分录音']
 ].map(([k,label,n,sub])=>'<button data-p="stat:'+k+'"><span>'+label+'</span><b>'+n+'</b><small>'+sub+'</small></button>').join('')+'</div>'

export async function records(ctx){
 const {body,data}=ctx
 let filters=data.filters??={},preview,serial=0,timer,page
 const [targets,versions]=await Promise.all([ctx.read('targets'),ctx.read('flows')])
 if(!ctx.alive())return
 delete data.stack
 data.players??={}
 const flowMap=flowOptions(versions);flowMap['']='全部流程版本'
 body.innerHTML=title('通话记录','按拨出时点倒序。点击记录同屏复听，新页打开可逐通对照。',btn('export','脱敏下载','secondary')+btn('refresh','刷新','secondary','repeat'))+
 '<div data-totals></div><div class="p-split"><section class="panel"><form class="p-filter">'+
 '<div class="p-row"><input aria-label="搜索通话" name="q" type="search" placeholder="通话号、系统、IP、分机、流程" value="'+esc(filters.q)+'">'+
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
 choose('delivery','主叫流程',choices('全部状态','COMPLETE LATE PARTIAL STOPPED NOT_STARTED UNKNOWN'),filters.delivery)+
 choose('observation','对端观测',choices('全部表现','VOICE OVERLAP SILENT NO_RTP UNTRUSTED UNDECODABLE UNKNOWN'),filters.observation)+
 choose('recording','录音',choices('全部录音','READY PARTIAL NONE FAILED PENDING'),filters.recording)+
 choose('hasAudio','可回听性',{'':'不限','1':'有实录','0':'无实录或保存失败'},filters.hasAudio||'')+'</div></form>'+
 '<div data-tags></div><div data-data></div><div class="p-pager spread"></div></section>'+
 '<section class="panel pad p-detail" data-detail></section></div>'
 const form=body.querySelector('form'),box=body.querySelector('[data-data]'),host=body.querySelector('[data-detail]')
 const pager=body.querySelector('.p-pager'),tags=body.querySelector('[data-tags]')
 if(data.edit)for(const [k,v] of Object.entries(data.edit)){
  const field=form.elements.namedItem(k)
  if(field)field.value=v
 }
 form.oninput=form.onchange=()=>{data.edit=Object.fromEntries(new FormData(form));persist()}
 const scope=()=>{
  const {start,end,...q}=filters
  if(start)q.from=Date.parse(start+'T00:00:00+08:00')
  if(end)q.until=Date.parse(end+'T00:00:00+08:00')+86400000
  if(data.upper!=null)q.upper=data.upper
  return q
 }
 async function query(restart=false,cursor='',locate=''){
  const n=++serial
  const params=new URLSearchParams({...scope(),limit:8,cursor,locate})
  if(restart)params.delete('upper')
  const result=await ctx.read('calls?'+params)
  if(!ctx.alive()||serial!==n)return
  page=result;data.upper=page.upper
  body.querySelector('[data-totals]').innerHTML=stats(page.totals)
  const items=page.rows
  const pos=page.offset
  pager.innerHTML='<small>'+(items.length?pos+1:0)+'–'+(pos+items.length)+' / '+page.totals.total+' 通</small><div class="buttons">'+
   btn('prev','上一页','ghost','',page.previous?'':'disabled')+btn('next','下一页','ghost','',page.next?'':'disabled')+'</div>'
  const applied=Object.keys(filters).filter(k=>k!=='flowRevision')
  tags.innerHTML='<span data-new '+(page.newer?'':'hidden')+'>'+btn('refresh','有新记录，刷新查看','text')+'</span>'+
   (applied.length?'<div class="p-applied">'+applied.map(k=>'<small>'+esc(k==='attention'?'需关注':k==='hasAudio'?(filters[k]==='1'?'有实录':'无实录或保存失败'):k==='connected'?'成功应答':k==='flowId'?flowMap[filters.flowId+'/'+filters.flowRevision]||filters[k]:label(filters[k]))+'</small>').join('')+btn('clear','清空筛选','text')+'</div>':'')
  box.innerHTML=items.length?boxList(['拨出时间 ↓','被测系统 / 流程','呼叫 / 主叫','对端 / 录音'],items.map(c=>
   '<tr data-id="'+c.id+'"><td>'+btn('pick:'+c.id,range(c.dialMs||c.startedMs).slice(6),'text')+'<small>'+range(c.startedMs).slice(0,5)+' · '+idText(c.id).slice(0,6)+'</small></td>'+
   '<td title="'+esc(c.uri)+'"><b>'+esc(c.name)+'</b><small>'+esc(c.title)+' · v'+c.flowRevision+'</small><small>'+label(c.kind)+' · '+sec(c.sent*20)+'</small></td>'+
   '<td>'+badge(c.result)+'<small>'+label(c.delivery)+'</small></td><td>'+badge(c.observation)+'<small>'+label(c.recording)+'</small></td></tr>').join(''),'p-calls'):
   '<div class="p-empty"><h2>'+(applied.length?'没有符合条件的通话':'还没有拨测记录')+'</h2><p>未拨出的时点保留在执行监测和计划日志里。</p>'+
   (applied.length?btn('clear','重置条件'):btn('go:probeTargets','登记拨测地址','secondary','target')+btn('go:probeFlows','编排固定流程','text','wave'))+'</div>'
  if(locate&&!items.some(c=>c.id===locate))ctx.notify('原通话已不在本次筛选范围，请核对条件或通话状态。')
  const selected=items.find(c=>c.id===data.selected)||items[0]
  if(!selected){
   preview?.release();preview=null;delete data.selected;host.innerHTML='<div class="p-empty"><h2>通话详情</h2><p>查询后选择一通，查看双轨、逐句时间点和信令。</p></div>'
  }else if(!preview||selected.id!==data.selected)await select(selected.id)
  else highlight(selected.id)
  persist()
 }
 function highlight(id){
  box.querySelectorAll('tr[data-id]').forEach(row=>row.setAttribute('aria-selected',String(row.dataset.id===id)))
 }
 function select(id){
  preview?.release()
  data.selected=id;data.players[id]??={};highlight(id)
  host.innerHTML='<p>正在读取通话…</p>'
  preview=showDetail(ctx,host,id,data.players[id])
  persist();return preview.ready
 }
 box.onclick=e=>{
  const row=e.target.closest('tr[data-id]')
  if(row&&!e.target.closest('button'))select(row.dataset.id)
 }
 function formFilters(){
  const {flow,...next}=Object.fromEntries([...new FormData(form)].filter(([,v])=>v.trim()))
  if(flow)[next.flowId,next.flowRevision]=flow.split('/')
  if(next.start&&next.end&&next.end<next.start)throw Error('结束日期不得早于开始日期')
  data.filters=filters=next;delete data.edit
 }
 form.onsubmit=e=>{e.preventDefault();ctx.run(()=>{formFilters();return query(true)})}
 function clear(){
  for(const el of form.elements)if(el.name)el.value=''
  filters=data.filters={};delete data.edit
 }
 ctx.action=async(a,arg)=>{
  if(a==='pick')return select(arg)
  if(a==='filters'){body.querySelector('[data-more]').hidden=!(data.more=!data.more);return}
  if(a==='stat'){
   clear()
   if(arg==='connected'||arg==='attention')filters[arg]='1'
   if(arg==='complete'){filters.delivery='COMPLETE';form.elements.delivery.value='COMPLETE'}
   return query(true)
  }
  if(a==='clear'){clear();return query(true)}
  if(a==='refresh')return query(true,'',data.selected)
  if(a==='next'&&page.next)return query(false,page.next)
  if(a==='prev'&&page.previous)return query(false,page.previous)
  if(a==='export'){
   const output={calls:[]},q=scope()
   let cursor=''
   do{
    const batch=await ctx.read('calls/export?'+new URLSearchParams({...q,limit:200,cursor}))
    if(!ctx.alive())return
    output.totals??=batch.totals;output.definition=batch.definition;output.calls.push(...batch.calls);cursor=batch.next
   }while(cursor)
   if(output.calls.length!==output.totals.total)throw Error('导出期间记录范围变化，请刷新后重试')
   const link=document.createElement('a')
   link.href=URL.createObjectURL(new Blob([JSON.stringify(output,null,2)],{type:'application/json'}));link.download='固定拨测-脱敏记录.json';link.click()
   setTimeout(()=>URL.revokeObjectURL(link.href),500);return
  }
  return preview?.action(a,arg)
 }
 async function incoming(){
  try{
   if(!document.hidden&&data.upper!=null&&(await ctx.read('calls/upper')).upper>data.upper){
    if(ctx.alive()){
     const button=tags.querySelector('[data-new]')
     if(button)button.hidden=false
    }
   }
  }catch{}
  if(ctx.alive())timer=setTimeout(incoming,3000)
 }
 ctx.cleanup(()=>{clearTimeout(timer);preview?.release()})
 await query(false,'',data.selected)
 if(ctx.alive())timer=setTimeout(incoming,3000)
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
