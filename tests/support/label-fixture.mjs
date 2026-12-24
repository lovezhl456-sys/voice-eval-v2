import tone from './tone.cjs'
import {randomUUID} from 'node:crypto'

// 两段 500 ms 声音，中间 800 ms 静音。仅在隔离库验证时序和双轨。
export function labelWav(f=.13,empty=false){
 const first=tone(f),last=tone(f+.02)
 const wave=Buffer.concat([first,Buffer.alloc(800*32),last.subarray(44)])
 wave.writeUInt32LE(wave.length-8,4)
 wave.writeUInt32LE(wave.length-44,40)
 if(empty)wave.fill(0,44)
 return wave
}
export function trackForm(name,{train=false,silent=false,duplicate=false}={}){
 const data=new FormData()
 const pitch=.08+parseInt(randomUUID().slice(0,8),16)/4294967296*.08
 const main=labelWav(pitch,silent)
 for(const [k,v] of Object.entries({title:name,name,lang:'zh',rights:'仅用于隔离测试',assignee:'复核',
   split:train?'train':'evaluation',allowed:train}))data.set(k,String(v))
 data.set('customer',new Blob([main]),'input.wav')
 data.set('peer',new Blob([duplicate?main:labelWav(pitch+.1)]),'peer.wav')
 return data
}
export const timingPoint={startMs:0,endMs:500,text:'',intent:'turn',tail:'hold',notes:'时序确认',status:'timing',words:[]}
