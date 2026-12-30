import {esc,btn,post,code,badge,note,sec,ms,stamp,idText,pair,label,prettyAmount} from '../common.js'
import {signals} from './progress.js'
import {bindPlayer} from './player.js'
import {openTab} from '../../workspace/index.js'

function summary({call:c,report:r}){
 const measure=r?.checks
 const rows=[]
 if(c.delivery==='LATE'&&r?.timing){
  const t=r.timing
  const cause=t.overGuard?'实发帧最大滞后 '+(t.maxLagUs/1000).toFixed(3)+' ms':c.notice
  rows.push(note(cause+'。迟到保护 '+ms(t.guardMs)+'，已发 '+c.sent+' 帧，未发 '+(c.total-c.sent)+' 帧。未发部分不计为丢包。','amber'))
 }else if(c.notice)rows.push(note(c.notice,'amber'))
 if(c.result==='UNKNOWN')rows.push(note('出站意图已登记，发出事实待核。后台不会自行重拨。','amber'))
 if(c.recording!=='READY')rows.push(note('录音 · '+label(c.recording)+(c.recording==='PARTIAL'?'。仅可回听有证据的范围。':''),'amber'))
 if(measure?.overlapMs>0)rows.push(note('片段相交 '+ms(measure.overlapMs)+'，双方同时有声 '+ms(measure.bothMs)+'。需听原声判断是否抢答。','amber'))
 if(r?.release==='UNKNOWN')rows.push(note('缺少拆线确认，请核对电话端记录。','amber'))
 return rows.join('')
}
function sentences(detail){
 const {call:c,flow,report}=detail
 const voiced=report?.checks?.remoteSegments||[]
 const rows=flow.manifest.segments.filter(s=>s.type==='PLAY').map(s=>{
  const actual=report?.checks.steps.find(x=>x.type==='PLAY'&&x.index===s.index)
  const available=actual?.sent&&c.sent>s.from
  const line=available?'实发 '+(actual.actualUs/1000000).toFixed(3)+' 秒 · 偏差 '+((actual.actualUs-s.from*20000)/1000).toFixed(2)+' ms · '+actual.sent+'/'+(s.until-s.from)+' 帧':
    c.delivery==='UNKNOWN'?'实发待核':c.endedMs?'未执行':'等待实发记录'
  const disabled=!available||!detail.tracks.some(t=>['CALLER','MIX'].includes(t.role)&&t.samples/16>s.from*20)
  const info=actual?.overlapMs!=null?' · 相交 '+actual.overlapMs+' ms / 同时有声 '+actual.bothMs+' ms':''
  return {from:s.from,html:'<button class="p-sentence" data-p="seek:'+s.from*20+'" '+(disabled?'disabled':'')+'>'+
   code(sec(s.from*20))+'<b>第 '+s.index+' 句</b><span>'+esc(s.clip.text||s.clip.title)+'<small>'+esc(line+info)+'</small></span></button>'}
 })
 for(const s of voiced)rows.push({from:s.from,html:'<button class="p-sentence isRemote" data-p="seek:'+s.from*20+'" '+(!detail.tracks.some(t=>t.role==='REMOTE')?'disabled':'')+'>'+
  code(sec(s.from*20))+'<b>对端</b><span>本端实收 · '+sec((s.until-s.from)*20)+'</span></button>'})
 const point=report?.checks.firstBothMs
 return (point!=null?btn('seek:'+Math.max(0,point-2000),'从首次同时有声前 2 秒听','text','ear'):'')+
  rows.sort((a,b)=>a.from-b.from).map(x=>x.html).join('')+'<p class="small">文字为计划文案。对端按本机接收音轨标记，未提供转写与内部耗时。</p>'
}
function facts({call:c,binding:b,report:r,tracks}){
 const line=b.route.line,target=b.route.target
 return '<dl class="p-facts">'+pair('通话号',c.id)+pair('请求号',c.requestId)+pair('计划号',c.planId||'单次')+pair('复测来源',c.sourceId||'—')+
 pair('拨测系统',target.name+' v'+target.revision)+pair('线路',line.name+' · '+idText(b.route.lineRevision))+pair('主叫身份',line.caller)+pair('本机 RTP',line.rtpPort)+
 pair('媒体地址',target.mediaIp)+pair('编码',c.codec)+pair('原定时点',stamp(c.dueMs,b.zone)+' '+b.zone)+pair('实际拨出',stamp(c.dialMs,b.zone))+
 pair('启动偏差',c.dialMs!=null?ms(c.dialMs-c.dueMs):'未知')+pair('成功应答',stamp(c.connectedMs,b.zone))+
 pair('媒体起点',stamp(r?.originMs,b.zone))+pair('结束',stamp(c.endedMs,b.zone))+pair('发起拆线',label(r?.endedBy))+
 pair('释放',label(r?.release))+pair('录音用途',b.choice.purpose)+pair('费用预留',prettyAmount(b.choice.reserveMicros))+
 pair('实际费用','无话费回执')+pair('锁定源轨',b.pcmHash)+pair('实发源轨',r?.timing.pcmHash)+pair('G.711 载荷',r?.timing.payloadHash)+
 tracks.map(t=>pair(label(t.role)+'可读',stamp(t.readyMs)+' · '+t.samples+' 点')).join('')+'</dl>'
}
function measurements(r){
 if(!r)return '<p>没有足够的媒体证据。</p>'
 const rx=r.rx,t=r.timing
 return '<dl class="p-facts">'+pair('首个 RTP',ms(rx.firstPacketMs))+pair('首次解码',ms(rx.firstDecodedMs))+
 pair('首次有效声',ms(rx.firstVoiceMs))+pair('早期包',rx.early)+pair('实收 / 解码',rx.packets+' / '+rx.decoded)+pair('来源不符 / 无效',rx.untrusted+' / '+rx.invalid)+
 pair('序号缺口 / 回补',rx.gaps+' / '+rx.recovered)+pair('最终序号缺失',rx.missing)+
 pair('迟到保护',ms(t.guardMs))+pair('实发越限帧',t.sentUs.length?t.overGuard:'无帧')+
 pair('实发 P95 / 最大滞后',t.sentUs.length?t.p95LagUs+' / '+t.maxLagUs+' μs':'无帧')+pair('请求挂断',t.hangupUs==null?'—':(t.hangupUs/1000).toFixed(2)+' ms')+'</dl>'+
 '<p>'+esc(r.checks.rule)+'</p>'+r.checks.steps.map(s=>'<div class="p-line">'+code(sec(s.from*20))+'<span>'+({PLAY:'播放 '+s.index,SILENCE:'静默',LISTEN:'尾部留听',HANGUP:'计划挂断'}[s.type])+' · '+s.sent+' 帧 · '+label(s.evidence)+
  (s.actualUs!=null?' · 首帧 '+(s.actualUs/1000).toFixed(2)+' ms · 末帧 '+(s.lastUs/1000).toFixed(2)+' ms':'')+
  (s.firstRemoteMs==null?'':' · 有声 '+ms(s.firstRemoteMs))+'</span></div>').join('')
}
export function showDetail(ctx,host,id,view,full=false){
 let serial=0,player,disposed=false,poll,detail
 async function render(){
  const ticket=++serial
  const data=await ctx.read('calls/'+id)
  if(disposed||!ctx.alive()||ticket!==serial)return
  detail=data
  const c=detail.call
  const done=c.endedMs!=null&&c.recording!=='PENDING'
  if(!player){
   host.innerHTML='<div data-summary></div><div data-player></div><div class="p-subnav">'+[['words','逐句回听'],['signal','拨测过程'],['media','时间点'],['snapshot','任务快照']].map(([k,l])=>btn('panel:'+k,l,'ghost')).join('')+'</div>'+
    '<div class="p-points" data-scroll></div><div class="buttons" data-footer></div>'
   player=bindPlayer(ctx,host.querySelector('[data-player]'),detail,view)
  }else player.update(detail)
  host.querySelector('[data-summary]').innerHTML='<div class="spread"><div>'+code('通话 '+idText(c.id))+' '+badge(c.result)+'</div><div class="buttons">'+
   (full?'':btn('call:'+id,'新页打开 ↗','text'))+btn('repeat','按此复测','text','repeat')+'</div></div>'+
   '<h2>'+esc(c.title)+' <small>v'+c.flowRevision+'</small></h2><p>'+esc(c.name)+' · '+code(c.uri)+'</p>'+
   '<div class="tags">'+badge(c.delivery)+badge(c.observation)+badge(c.recording)+'<small>'+c.sent+' / '+c.total+' 帧</small></div>'+
   summary(detail)+(done?'':btn('task:'+c.requestId,'查看实时进度','text','wave'))
  host.querySelector('[data-footer]').innerHTML=btn('same','同版通话','text')+btn('plan','复制为计划','text')+
   (done?btn('rebuild','重建可用材料','text'):'')+(c.planId?btn('log:'+c.planId,'计划日志','text'):'')
  const points=host.querySelector('.p-points'),top=points.scrollTop
  await panel(view.panel||'words')
  points.scrollTop=top
  if(!done&&!disposed)poll=setTimeout(()=>ctx.run(render),1200)
 }
 async function panel(key){
  view.panel=key
  const area=host.querySelector('.p-points')
  for(const b of host.querySelectorAll('.p-subnav button'))b.setAttribute('aria-pressed',String(b.dataset.p==='panel:'+key))
  if(key==='signal'){
   const events=await ctx.read('calls/'+id+'/events')
   if(ctx.alive()&&!disposed&&view.panel===key)area.innerHTML=signals(events)
  }else area.innerHTML=key==='snapshot'?facts(detail):key==='media'?measurements(detail.report):sentences(detail)
 }
 async function action(a,arg){
  if(!detail||disposed)return
  if(a==='panel')return panel(arg)
  if(a==='seek')return player.jump(+arg)
  if(a==='rebuild'){
   const rebuilt=await post('calls/'+id+'/rebuild')
   if(!ctx.alive()||disposed)return
   await render();ctx.notify(rebuilt.length?'已核对可用原件，重建派生材料，未拨号。':'无可恢复的实录，已保留原始信令。');return
  }
  const c=detail.call
  if(a==='same')return openTab('probes',{fresh:true,data:{filters:{flowId:c.flowId,flowRevision:c.flowRevision}}})
  if(a==='repeat'||a==='plan'){
   const b=detail.binding
   openTab(a==='plan'?'probePlan':'probeDial',{fresh:true,data:{preset:{sourceCallId:id,target:c.targetId+'/'+c.targetRevision,
    flow:c.flowId+'/'+c.flowRevision,purpose:b.choice.purpose,amount:String(b.choice.reserveMicros/1000000),original:c.uri+' · '+c.codec+' · v'+c.targetRevision}}})
  }
 }
 const ready=ctx.run(render)
 return {ready,action,release(){disposed=true;clearTimeout(poll);player?.release()}}
}
