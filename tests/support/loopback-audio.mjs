// 仅绑定回环、无模型。FISH 和 STREAM 共享合成包表与源侧计数，按各自真实协议收发。
import {createServer as http} from 'node:http'
import {createServer as tcp} from 'node:net'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {performance} from 'node:perf_hooks'

export function pcm(samples,value=1500){
 const bytes=Buffer.alloc(samples*2)
 for(let i=0;i<samples;i++)bytes.writeInt16LE(value,2*i)
 return bytes.toString('base64')
}

// 只处理本测试用的短 JSON 消息和关闭帧。连在一起或分批到达的客户端帧均可接收。
function websocket(socket,receive){
 let buffer=Buffer.alloc(0)
 function packet(bytes,opcode=1,final=true){
  if(bytes.length>65535)throw Error('测试消息过长')
  const header=Buffer.alloc(bytes.length<126?2:4)
  header[0]=(final?0x80:0)|opcode
  header[1]=bytes.length<126?bytes.length:126
  if(header.length===4)header.writeUInt16BE(bytes.length,2)
  socket.write(Buffer.concat([header,bytes]))
 }
 socket.on('data',chunk=>{
  buffer=Buffer.concat([buffer,chunk])
  while(buffer.length>=6){
   const opcode=buffer[0]&15
   let length=buffer[1]&127
   if(length===127||!(buffer[1]&128))return socket.destroy()
   const base=length===126?4:2
   if(length===126)length=buffer.readUInt16BE(2)
   if(buffer.length<base+4+length)return
   const key=buffer.subarray(base,base+4)
   const data=buffer.subarray(base+4,base+4+length)
   buffer=buffer.subarray(base+4+length)
   for(let i=0;i<data.length;i++)data[i]^=key[i%4]
   if(opcode===1)receive(JSON.parse(data.toString()))
   else if(opcode===8)return socket.end()
  }
 })
 return (object,split=false)=>{
  if(!object){packet(Buffer.from([3,232]),8);return}
  const bytes=Buffer.from(JSON.stringify(object))
  if(!split)return packet(bytes)
  packet(bytes.subarray(0,31),1,false)
  packet(bytes.subarray(31),0)
 }
}

const health={ok:true,service:'fish-realtime-mac',evaluation_policies:['native']}
export async function loopback(kind,scenario){
 const fish=kind==='FISH',calls=[],clients=new Set()
 function open(socket){
  clients.add(socket);socket.setNoDelay(true)
  socket.on('error',()=>{});socket.on('close',()=>clients.delete(socket))
  const record={index:calls.length,frames:0,received:[],outgoing:[],end:false}
  calls.push(record)
  let send
  const id='fixture_private_id'
  const msg=(type,data={})=>send({type,...data})
  const api={
   record,
   start:(key=id)=>fish?msg('response.created',{response:{id:key}}):msg('start',{id:key}),
   audio:(n,value=1500,{key=id,alias=false,split=false}={})=>{
    const block=pcm(n,value)
    record.outgoing.push({n,value,index:record.frames-1})
    if(fish)send({type:alias?'response.audio.delta':'response.output_audio.delta',response_id:key,delta:block},split)
    else msg('audio.delta',{pcm:block,id:key})
   },
   done:(key=id)=>fish?msg('response.done',{response:{id:key,status:'completed'}}):msg('done',{id:key}),
   cancel:(key=id,replace=false)=>fish?msg('response.cancelled',{response_id:key}):msg(replace?'replace':'cancel',{id:key}),
   close:()=>socket.destroy(),
   raw:obj=>send(obj)
  }
  function receive(m){
   if(m.type==='open'){
    if(!scenario.noHandshake)msg('ready',{protocol:m.protocol,version:m.version})
   }else if(m.type==='session.update'){
    msg('session.updated',{session:{evaluation_policy:m.session.evaluation_policy}})
   }else if(m.type==='input.audio'||m.type==='input_audio_buffer.append'){
    const n=record.frames++
    record.received.push([m.index??n,performance.now()])
    scenario.frame(api,n)
   }else if(['stop','close','session.end'].includes(m.type)){
    record.end=true
    if(!scenario.noClose){
     if(fish)send(null)
     else socket.end()
    }
   }
  }
  if(fish){
   send=websocket(socket,receive)
   msg('session.created')
  }else{
   send=object=>socket.write(JSON.stringify(object)+'\n')
   let lines=''
   socket.setEncoding('utf8')
   socket.on('data',chunk=>{
    lines+=chunk
    let at
    while((at=lines.indexOf('\n'))>=0){
     const line=lines.slice(0,at);lines=lines.slice(at+1)
     receive(JSON.parse(line))
    }
   })
  }
 }
 const server=fish?http((req,res)=>{
  if(req.url!=='/health'){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(health))
 }):tcp(open)
 if(fish)server.on('upgrade',(req,socket)=>{
  if(req.url==='/health'){
   const body=JSON.stringify(health)
   return socket.end('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '+body.length+'\r\n\r\n'+body)
  }
  if(req.url!=='/v1/realtime'||!req.headers['sec-websocket-key'])return socket.destroy()
  const key=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+key+'\r\n\r\n')
  open(socket)
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 return {calls,address:(fish?'http':'tcp')+'://127.0.0.1:'+server.address().port,close(){
  for(const socket of clients)socket.destroy()
  server.close()
 }}
}
