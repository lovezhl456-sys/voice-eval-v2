// 不依赖系统音色或用户录音的 PCM16 提示音。
module.exports=function tone(frequency=.15){
  const wav=Buffer.alloc(44+16000)
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16)
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28)
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(16000,40)
  for(let i=0;i<8000;i++)wav.writeInt16LE(Math.round(4000*Math.sin(i*frequency)),44+2*i)
  return wav
}
