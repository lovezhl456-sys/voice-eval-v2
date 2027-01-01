// 两个 UDP 套接字仅绑定回环。接收原始 RTP 载荷，信令重传保持同一会话。
import assert from 'node:assert/strict'
import {createSocket} from 'node:dgram'
import {once} from 'node:events'
import {createHash} from 'node:crypto'

export const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const ip='127.0.0.1'
const field=(s,key)=>s.split('\r\n').find(x=>x.toLowerCase().startsWith(key.toLowerCase()+':'))?.split(':').slice(1).join(':').trim()
const time=()=>Number(process.hrtime.bigint()/1000n)
async function socket(){
 const s=createSocket('udp4')
 s.bind(0,ip);await once(s,'listening');return s
}
export async function endpoint(name){
 const sip=await socket(),rtp=await socket(),extra=await socket(),port=sip.address().port
 const calls=[],timers=new Set(),received=new Map()
 const state={mode:'normal',delay:0}
 function later(fn,ms){
  const id=setTimeout(()=>{timers.delete(id);fn()},ms)
  timers.add(id)
 }
 sip.on('message',(data,peer)=>{
  assert.equal(peer.address,ip)
  const text=data.toString(),line=text.split('\r\n')[0],call=field(text,'call-id'),cseq=field(text,'cseq')
  const head=key=>field(text,key)
  const send=message=>sip.send(message,peer.port,ip)
  const response=(code,body='')=>'SIP/2.0 '+code+'\r\nVia: '+head('Via')+'\r\nFrom: '+head('From')+'\r\nTo: '+head('To')+(head('To').includes(';tag=')?'':';tag=fixture')+
    '\r\nCall-ID: '+call+'\r\nCSeq: '+cseq+'\r\nContact: <sip:agent@'+ip+':'+port+'>\r\n'+(body?'Content-Type: application/sdp\r\n':'')+'Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body
  const mode=state.mode
  let item=received.get(call)
  if(!item){
   assert.ok(line.startsWith('INVITE sip:'))
   assert.ok(line.includes('127.0.0.1:'+port+' SIP/2.0'))
   assert.ok(text.includes('c=IN IP4 127.0.0.1'))
   const [,p,pt]=text.match(/m=audio (\d+) RTP\/AVP (\d+)/)
   item={name,call,mode,caller:head('From')?.match(/sip:([0-9]+)@/)?.[1],uri:line.split(' ')[1],pt:+pt,peer:+p,signals:[],payload:[],at:[],wall:Date.now(),origin:time(),identifiers:[]}
   calls.push(item);received.set(call,item)
   const mediaAddress=mode==='badMedia'?'127.0.0.2':ip
   const codec=mode==='badCodec'?(item.pt===8?0:8):item.pt
   const sdp='v=0\r\no=lab 1 1 IN IP4 '+ip+'\r\ns=probe\r\nc=IN IP4 '+mediaAddress+'\r\nt=0 0\r\nm=audio '+rtp.address().port+' RTP/AVP '+codec+'\r\na=ptime:20\r\na=sendrecv\r\n'
   item.answer=()=>send(response('200 OK',sdp))
   item.cancel=()=>send(response('487 Request Terminated'))
   item.bye=()=>send('BYE sip:lab@'+ip+' SIP/2.0\r\nVia: SIP/2.0/UDP '+ip+':'+port+';branch=z9hG4bKbye\r\nFrom: '+head('To')+';tag=fixture\r\nTo: '+head('From')+'\r\nCall-ID: '+call+'\r\nCSeq: 3 BYE\r\nContent-Length: 0\r\n\r\n')
   item.signal=code=>send(response(code))
   const outcome={busy:'486 Busy Here',reject:'603 Decline',auth:'401 Unauthorized'}[mode]
   if(outcome)item.signal(outcome)
   else if(mode!=='timeout'){
    const ring=()=>item.signal('180 Ringing')
    if(mode==='lateRing')later(ring,600)
    else ring()
    if(mode==='early')rtp.send(Buffer.alloc(172),item.peer,ip)
    if(!['ring','lateRing','race'].includes(mode)){
     if(state.delay)later(item.answer,state.delay)
     else item.answer()
    }
   }
  }else if(line.startsWith('BYE ')&&mode!=='noAck')send(response('200 OK'))
  else if(line.startsWith('CANCEL ')){
   send(response('200 OK'))
   if(mode==='race'){item.answer();later(item.answer,30)}
   else item.cancel()
  }else if(line.startsWith('ACK ')&&mode==='repeat'&&!item.duplicate){item.duplicate=true;later(item.answer,80)}
  item.signals.push([line,cseq,time()-item.origin])
 })
 rtp.on('message',(packet,from)=>{
  const item=calls.at(-1)
  assert.equal(from.port,item.peer)
  assert.equal(packet.length,172)
  assert.equal(packet[1]&127,item.pt)
  item.at.push(time()-item.origin);item.payload.push(packet.subarray(12))
  const n=item.at.length-1,mode=item.mode
  item.identifiers.push([packet.readUInt16BE(2),packet.readUInt32BE(4),packet.readUInt32BE(8)])
  if(state.onFrame)return state.onFrame({item,n,packet,send:b=>rtp.send(b,item.peer,ip),other:b=>extra.send(b,item.peer,ip)})
  if(mode==='none')return
  if(mode==='drop'&&n===394)item.bye()
  const reply=Buffer.from(packet)
  if(mode==='badRtp')reply[1]=97
  if(mode==='silent')reply.fill(item.pt===8?213:255,12)
  if(mode==='slow'||mode==='interrupt'||mode==='normal'){
   const voiced=mode==='slow'?n>=480&&n<611&&!(n>=581&&n<585):mode==='interrupt'?n>=265&&n<336:n>=3&&n<65
   reply.fill(voiced?35:item.pt===8?213:255,12)
  }
  if(mode==='reorder'){
   if(n===4){item.hold=reply;return}
   if(n===9)return
   if(n===5){rtp.send(reply,item.peer,ip);rtp.send(item.hold,item.peer,ip);return}
  }
  if(mode==='untrusted')extra.send(reply,item.peer,ip)
  else rtp.send(reply,item.peer,ip)
 })
 return {name,port,calls,state,close(){for(const t of timers)clearTimeout(t);for(const s of [sip,rtp,extra])s.close()}}
}
export function facts(c){
 const {payload,at,identifiers,signals,uri,pt,mode,call,name,wall}=c
 identifiers.forEach(([seq,ts,ssrc],i)=>{
  assert.equal((seq-identifiers[0][0])&65535,i)
  assert.equal((ts-identifiers[0][1])>>>0,i*160)
  assert.equal(ssrc,identifiers[0][2])
 })
 return {name,call,mode,uri,caller:c.caller,rtpPort:c.peer,pt,wall,signals,headers:identifiers[0],frames:at.length,payloadHash:hash(Buffer.concat(payload)),at}
}
