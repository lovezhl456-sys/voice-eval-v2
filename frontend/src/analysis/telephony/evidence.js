// 信令计时和媒体帧各自有起点。始终只在同一观测侧的同一行内计算间隔。
export const clocks=[
 {key:'signal',title:'SIP 信令',basis:'本侧单调时钟',events:[
  ['inviteMs','发起或收到邀请'],['connectedMs','接通'],['byeMs','挂断'],['byeAckMs','挂断确认']
 ]},
 {key:'media',title:'RTP 媒体',basis:'本侧媒体帧',events:[
  ['firstPacketMs','首个包'],['firstDecodedMs','首次解码'],['firstVoiceMs','有效起声'],
  ['byeMs','挂断时帧位置'],['lastPacketMs','末包']
 ]}
]

export const counters=[
 ['received','收到'],['decoded','采纳解码'],['invalid','无效'],['sent','发送'],
 ['gaps','序号缺口'],['recovered','回补'],['reordered','乱序'],['late','迟到'],
 ['duplicates','重复'],['wraps','回绕'],['unclassified','无法归类'],['afterBye','挂断后收到']
]

const warnings={
 NOT_CONNECTED:'未见接通确认',NO_RTP:'未收到媒体包',UNDECODABLE:'未获得可解码帧',
 SILENT:'已解码，未检出有效声音',INVALID_PACKET:'存在无效包',GAPS:'存在序号缺口',
 UNCLASSIFIED:'有包无法归类',NO_BYE:'未记录挂断',NO_BYE_ACK:'未见挂断确认',
 AFTER_BYE:'挂断后仍收到媒体包',POST_BYE_UNKNOWN:'未观测挂断后媒体'
}

export const sideName=leg=>leg.side==='caller'?'主叫侧':leg.side==='callee'?'被叫侧':'观测侧未知'
export const codecName=leg=>['PCMA','PCMU'].includes(leg.codec)?leg.codec:'编码未记录'
export const known=value=>Number.isFinite(value)&&value>=0
export const clockValue=value=>known(value)?value+' ms':'—'

function gap(start,end){
 return known(start)&&known(end)&&end>=start?end-start:null
}

export function durations({signal={},media={}}){
 return [
  ['邀请到接通',gap(signal.inviteMs,signal.connectedMs),'同毫秒'],
  ['首包到解码',gap(media.firstPacketMs,media.firstDecodedMs),'同一帧'],
  ['解码到有声',gap(media.firstDecodedMs,media.firstVoiceMs),'同一帧'],
  ['挂断到确认',gap(signal.byeMs,signal.byeAckMs),'同毫秒']
 ]
}

export function findings(leg){
 const flags=Array.isArray(leg.flags)?leg.flags:[]
 const notes=flags.filter(key=>Object.hasOwn(warnings,key)).map(key=>warnings[key])
 const severe=flags.some(k=>['NOT_CONNECTED','NO_RTP','UNDECODABLE','SILENT','AFTER_BYE'].includes(k))
 const inspect=flags.length>0
 const audible=known(leg.media?.firstVoiceMs)
 if(!notes.length&&!audible)notes.push('缺少有效起声证据')
 const tone=severe?'red':inspect||!audible?'amber':'green'
 return {tone,notes,audible}
}

// 历史通话只说明留存了什么类型的记录，不能把旧事件坐标当作独立计时。
export function telephoneEvidence(call){
 const result=call?.result
 const phone=result?.trace?.phone
 const legs=Array.isArray(phone)?phone.filter(leg=>leg?.signal&&leg?.media&&leg?.packets):[]
 const legacy=result?.events?.filter(e=>/^(sip|rtp|phone)\./.test(e.type)).length||0
 const relevant=legs.length>0||legacy>0||['sip','inbound','loopback'].includes(result?.trace?.observer)
 return {legs,legacy,relevant}
}

// 这里只列通用字段和数字，不导出通话编号、目标地址、原始报文及听评内容。
export function exportRows(legs){
 const header=['观测侧','编码',...clocks.flatMap(c=>c.events.map(([,label])=>c.title+' · '+label+' ms')),
  ...counters.map(([,label])=>label+' 包'),'观察提示']
 const number=value=>known(value)?value:''
 return [header,...legs.map(leg=>[
  sideName(leg),codecName(leg),...clocks.flatMap(c=>c.events.map(([key])=>number(leg[c.key]?.[key]))),
  ...counters.map(([key])=>number(leg.packets?.[key])),findings(leg).notes.join('、')
 ])]
}
