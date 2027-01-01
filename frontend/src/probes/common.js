import {api,esc,icon,options,title,chip} from '../ui.js'
export {esc,icon,options,title,chip}
export const read=(path,signal)=>api('probes/'+path,undefined,{signal})
export const post=(path,body={})=>api('probes/'+path,body)
export const sound=(path,signal,data)=>api('probes/'+path,data,{signal,blob:true})
export const btn=(key,label,style='secondary',symbol='',extra='')=>'<button type="button" class="'+style+'" data-p="'+esc(key)+'" '+extra+'>'+(symbol?icon(symbol,15):'')+esc(label)+'</button>'
export const field=(name,label,value='',extra='')=>'<label>'+esc(label)+'<input name="'+name+'" value="'+esc(value)+'" '+extra+'></label>'
export const choose=(name,label,map,value)=>'<label>'+esc(label)+'<select name="'+name+'">'+options(map,value)+'</select></label>'
export const check=(name,label,flag=false)=>'<label class="inline"><input type="checkbox" name="'+name+'" '+(flag?'checked':'')+'>'+esc(label)+'</label>'
export const note=(v,tone='')=>'<div class="p-note '+tone+'">'+esc(v)+'</div>'
export const code=s=>'<span class="p-code">'+esc(s)+'</span>'
export const pair=(key,value)=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value??'未观测')+'</dd></div>'
export const idText=id=>id?.slice(0,8)||'—'
export const sec=n=>n==null?'—':(n/1000).toFixed(2)+' 秒'
export const ms=n=>n==null?'未观测':n+' ms'
export const stamp=(n,zone='Asia/Shanghai')=>n==null?'—':new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(n)
export const number=s=>s===''?null:Number(s)
export const versionKey=f=>f.id+'/'+f.revision
export function flowOptions(flows){
 return Object.fromEntries([['','请选择锁定流程'],...flows.map(f=>[versionKey(f),f.title+' · v'+f.revision+' · '+sec(f.frames*20)])])
}
export function destinationOptions(targets){
 return Object.fromEntries([['','请选择拨测地址'],...targets.map(({target:t,blocked})=>[t.id+'/'+t.revision,t.name+' · '+t.uri+' · v'+t.revision+(blocked?'（未就绪）':'')])])
}
export const states={
 NOW:'立即',AT:'指定时刻',INTERVAL:'周期',TIMES:'指定时点',
 PLAYING:'发送中',CORRUPT:'录音损坏',MISSING:'原件缺失',EXHAUSTED:'额度耗尽',
 DAILY_FULL:'今日已满',TOTAL_LIMIT:'累计次数已用完',BUDGET_LIMIT:'预留余额不足',
 DRAFT:'草稿',REVIEW:'待重新确认',ACTIVE:'已启用',PAUSED:'已暂停',TERMINATED:'已终止',FINISHED:'已结束',EXPIRED:'已过期',
 QUEUED:'等待',RESERVED:'已领取',SENDING:'发出待核',RUNNING:'执行中',ARCHIVING:'录音归档中',CANCELLED:'已撤销',SKIPPED:'已跳过',BLOCKED:'受阻',
 NOT_STARTED:'未开始',NOT_SENT:'未发送',DIALING:'呼叫中',RINGING:'振铃中',ANSWERED:'已应答',MEDIA:'通话中',CLOSING:'拆线中',STOPPING:'停止中',
 COMPLETED:'已接通',COMPLETE:'完整送帧',LATE:'时序越限',PARTIAL:'部分',STOPPED:'主动停止',REMOTE_ENDED:'对端提前挂断',
 REJECTED:'拒接',AUTH_REQUIRED:'需要认证',TIMEOUT:'无应答',BUSY:'忙线',NEGOTIATION_FAILED:'协商失败',MEDIA_ERROR:'媒体中断',
 VOICE:'观测到声音',OVERLAP:'同时有声',SILENT:'无有效声',PARTIAL_SILENT:'已收片段无声',NO_RTP:'未收媒体',UNDECODABLE:'无法解码',UNTRUSTED:'来源不符',
 UNKNOWN:'待核',INTERRUPTED:'进程中断',DONE:'已结束',NONE:'无录音',PENDING:'准备中',READY:'可回听',FAILED:'录音不可用',
 CALLER:'主叫',MIX:'合听',CONFIRMED:'释放已确认',NA:'不适用',REMOTE:'对端',LOCAL:'本机',GAPS:'接收有缺口',NO_RX:'无收音证据',ALREADY_VOICED:'起点已有声',ZERO:'零停顿',HANGUP:'挂断'
}
export const label=value=>states[value]||value||'—'
export const badge=v=>chip(label(v),['READY','COMPLETED','ACTIVE','COMPLETE','VOICE','DONE'].includes(v)?'green':['CORRUPT','MISSING','EXHAUSTED','DAILY_FULL','REJECTED','FAILED','MEDIA_ERROR','BLOCKED','UNKNOWN','PARTIAL','SILENT','PARTIAL_SILENT','OVERLAP','LATE','BUSY','NO_RTP','NEGOTIATION_FAILED'].includes(v)?'amber':'blue')
export const live=t=>['QUEUED','RESERVED','SENDING','RUNNING','ARCHIVING'].includes(t.state)
export const prettyAmount=n=>(Number(n)/1000000).toLocaleString('zh-CN',{maximumFractionDigits:6})+' 美元'
export function money(value){
 if(!/^\d{1,9}(\.\d{1,6})?$/.test(String(value)))throw Error('请以美元填写预留，最多六位小数')
 return Math.round(Number(value)*1000000)
}
export function pickChoice(form,lines,targets){
 const target=targets.find(x=>versionKey(x.target)===form.target)?.target
 if(!target)throw Error('请核对当前地址与修订')
 const lineRevision=target.lineRevision||lines.revision
 if(!lines.options[lineRevision])throw Error('出局线路已变更，请在地址簿重新核对')
 const [targetId,tr]=String(form.target||'').split('/'),[flowId,fr]=String(form.flow||'').split('/')
 if(!tr||!fr)throw Error('请选择已登记的地址和锁定流程')
 return {targetId,targetRevision:+tr,flowId,flowRevision:+fr,lineRevision,purpose:form.purpose,reserveMicros:money(form.amount),sourceCallId:form.sourceCallId||null}
}
export function boxList(header,body,cls=''){
 return '<div class="p-table '+cls+'" data-scroll><table><thead><tr>'+header.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>'
}
