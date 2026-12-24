// 仅在使用者主动连接麦克风时在 AudioWorklet 中载入。每 100 ms 上送五个 20 ms 帧。
class Recorder extends AudioWorkletProcessor {
 constructor(){super();this.block=new Int16Array(1600);this.index=0}
 process(inputs){
  const samples=inputs[0]?.[0]
  if(!samples)return true
  for(const v of samples){
   this.block[this.index++]=Math.round(Math.max(-1,Math.min(1,v))*32767)
   if(this.index===1600){
    this.port.postMessage(this.block.buffer,[this.block.buffer])
    this.block=new Int16Array(1600);this.index=0
   }
  }
  return true
 }
}
registerProcessor('voice-recorder',Recorder)
