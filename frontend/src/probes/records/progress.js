import {label,badge,esc,code,stamp,pair,sec,ms,btn} from '../common.js'
import {stopText} from './timing.js'
const events={TRACK_RESTORED:'原件恢复',TRACK_UNAVAILABLE:'录音不可用',MIX_REBUILT:'重建合听',FIRST_RTP:'首个 RTP',FIRST_DECODE:'首次解码',FIRST_VOICE:'首个有效声',BOTH_VOICE:'首次同时有声',INVITE:'首次发送 INVITE',RETRANSMIT:'信令重传',RINGING:'振铃',ANSWER:'成功应答',PROVISIONAL:'临时响应',ACK:'发送 ACK',RE_ACK:'重发 ACK',
 NEGOTIATED:'媒体协商完成',MEDIA:'启动主叫时钟',PLAY:'播放主叫段',BYE:'请求挂断',REMOTE_BYE:'对端挂断',BYE_OK:'拆线确认',
 CANCEL_PENDING:'等待取消',CANCEL:'发送取消',CANCEL_OK:'取消确认',REJECTED:'拒绝应答',SDP_ERROR:'协商失败',RELEASE_UNKNOWN:'释放待核',LATE:'时序越限'}
export function signals(data){
 return data.map(({seq,signal:s})=>'<div class="p-event"><small>'+seq+'</small>'+code(stamp(s.atMs).slice(11)+'.'+String(s.atMs%1000).padStart(3,'0'))+
 '<span>'+esc(events[s.kind]||s.kind)+' · '+esc(s.stop?stopText(s.stop):s.detail)+'</span></div>').join('')||'<p>等待信令证据</p>'
}
export function watchCall(ctx,host,id){
 let cursor=0,active=true,timer,log=[],updated=''
 async function poll(){
  try{
   const [detail,delta]=await Promise.all([ctx.read('calls/'+id),ctx.read('calls/'+id+'/events?after='+cursor)])
   if(!ctx.alive()||!active)return
   for(const event of delta)if(event.seq>cursor){log.push(event);cursor=event.seq}
   const {call:c,progress:p,report:r}=detail
   const rx=r?.rx||p?.rx,next=p?.nextAtMs
   updated=stamp(c.updatedMs)
   host.innerHTML='<section class="panel pad"><div class="spread"><h2>'+esc(c.title)+' · '+c.sent+' / '+c.total+' 帧</h2>'+badge(c.result)+'</div>'+
   '<progress max="'+c.total+'" value="'+c.sent+'"></progress><dl class="p-facts">'+pair('实际拨出',stamp(c.dialMs))+pair('接通',stamp(c.connectedMs))+
   pair('等待应答',c.dialMs?ms((c.connectedMs||c.endedMs||c.updatedMs)-c.dialMs):'—')+
   pair('已发主叫',sec(c.sent*20))+pair('当前步骤',c.endedMs?'已收尾':p?.currentStep?'第 '+p.currentStep+' 句':c.sent?'静默或留听':'未开始')+
   pair('下一句',next!=null&&!c.endedMs?sec(Math.max(0,next-c.sent*20))+' 后':'—')+
   pair('实收 / 解码',rx?rx.packets+' / '+rx.decoded:'—')+pair('有效起声',ms(rx?.firstVoiceMs))+
   pair('首次同时有声',ms(rx?.firstBothMs))+pair('录音',label(c.recording))+pair('数据时间',updated)+pair('发起拆线',label(r?.endedBy))+pair('拆线',label(r?.release))+
   pair('实录就绪',detail.tracks.map(t=>label(t.role)+' '+label(t.state)).join(' · ')||label(c.recording))+
   pair('波形',detail.tracks.length?detail.tracks.filter(t=>t.peaks.length>0).length+' / '+detail.tracks.length+' 轨':c.recording==='PENDING'?'准备中':'无可用音轨')+'</dl>'+
   (c.endedMs?btn('call:'+id,'打开通话记录','primary'):'')+'<div class="p-log">'+signals(log)+'</div></section>'
   if(c.endedMs&&c.recording!=='PENDING'&&cursor>=c.eventSeq)return
  }catch(e){if(active&&ctx.alive())host.innerHTML='<p class="warn">数据中断，上次更新时间 '+esc(updated||'未知')+'</p>'}
  if(ctx.alive()&&active)timer=setTimeout(poll,800)
 }
 poll()
 return ()=>{active=false;clearTimeout(timer)}
}
