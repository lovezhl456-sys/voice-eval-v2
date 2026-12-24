// 独立 SIP 对端。只向回环测试分机发包；可用 PCMU 文件替换合成提示音。
import dgram from 'node:dgram'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
const sip=dgram.createSocket('udp4'),rtp=dgram.createSocket('udp4')
const ip='127.0.0.1',port=Number(process.env.VOICE_SIP_PORT||15096),ext=process.env.VOICE_SIP_EXTENSION||'9909'
const bind=s=>new Promise(resolve=>s.bind(0,ip,resolve))
await Promise.all([bind(sip),bind(rtp)])
const id=randomUUID(),local=sip.address().port,media=rtp.address().port
const line='sip:'+ext+'@'+ip+':'+port
let to='<'+line+'>',heard=0,received=0,done=false,lastHeard=0
const body=['v=0','o=accept 1 1 IN IP4 '+ip,'s=V9 test','c=IN IP4 '+ip,'t=0 0','m=audio '+media+' RTP/AVP 0','a=rtpmap:0 PCMU/8000','a=ptime:20','a=sendrecv',''].join('\r\n')
function send(method,seq,content=''){
 const msg=[method+' '+line+' SIP/2.0','Via: SIP/2.0/UDP '+ip+':'+local+';branch=z9hG4bK'+randomUUID(),
  'From: <sip:9090@'+ip+'>;tag=probe','To: '+to,'Call-ID: '+id,'CSeq: '+seq+' '+method,'Max-Forwards: 5',
  'Contact: <sip:9090@'+ip+':'+local+'>',...(content?['Content-Type: application/sdp']:[]),
  'Content-Length: '+Buffer.byteLength(content),'',content].join('\r\n')
 sip.send(msg,port,ip)
}
const voice=process.argv[2]?await readFile(process.argv[2]):Buffer.from(Array.from({length:4800},(_,i)=>i%18<9?0x9f:0x1f))
let remote
sip.on('message',data=>{
 const msg=data.toString()
 if(!msg.startsWith('SIP/2.0 200')||!msg.includes(id))return
 if(msg.includes('1 INVITE')){
  to=msg.match(/To: (.+)\r/)[1]
  remote=Number(msg.match(/m=audio (\d+) RTP\/AVP 0/)[1])
  send('ACK',1)
 }else if(msg.includes('2 BYE'))done=true
})
rtp.on('message',data=>{
 if(data.length!==172||(data[1]&127)!==0)return
 received++
 if(data.subarray(12).some(v=>Math.abs(v-255)>4 && Math.abs(v-127)>4)){heard++;lastHeard=received}
})
try{
 for(let n=0;!remote&&n<20;n++){send('INVITE',1,body);await sleep(150)}
 assert.ok(remote,'SIP 未接通')
 const start=performance.now()
 for(let n=0;n<800;n++){
  const frame=Buffer.alloc(172,255)
  frame[0]=128;frame[1]=0;frame.writeUInt16BE(n,2);frame.writeUInt32BE(n*160,4);frame.writeUInt32BE(3456,8)
  if(n*160<voice.length)voice.copy(frame,12,n*160,n*160+160)
  rtp.send(frame,remote,ip)
  await sleep(Math.max(0,start+(n+1)*20-performance.now()))
  if(heard>6&&received-lastHeard>45&&n>voice.length/160+140)break
 }
 send('BYE',2)
 for(let i=0;i<12&&!done;i++)await sleep(50)
 assert.ok(done,'挂断未确认')
 assert.ok(heard>6,'接通后没有收到足够的有声帧')
 console.log({received,heard,bye:done})
}finally{sip.close();rtp.close()}
