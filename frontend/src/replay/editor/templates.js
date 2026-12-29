// 模板只含普通用户也能建立的源输入，不含判定或预期。
export const signal=(samples=480,level=1500,hz=0)=>({samples,level,hz,offset:0})
export function event(kind,frame=0,generation=1,turn=1,samples=480,level=1500){
 return {order:1,frame,phase:'BEFORE',kind,generation,turn,signal:kind==='AUDIO'?[signal(samples,level)]:[],fragment:false,alias:false}
}
export const fault=(scene,effect='DELAY')=>({order:1,effect,generation:1,firstPacket:1,lastPacket:1,
 fromFrame:0,toFrame:scene.frames-1,phase:'BEFORE',amount:1,chance:100})
export const blank=()=>({version:1,generator:1,protocol:'STREAM',rules:'audio-9.2',stop:'WINDOW',frames:50,cueMs:0,seed:71,events:[],faults:[]})
export const templates={
 three:['三包到达','改变第二包的到达帧，对照写轨后的余量。'],
 cancel:['同帧撤回','移动取消动作，观察取出但尚未写入的样点。'],
 limit:['上限积压','在采集上限附近持续收包，核对回答与队列。']
}
export function template(id){
 const s=blank()
 if(id==='three'){
  s.frames=3
  s.events=[event('START'),...[0,1,2].map(n=>event('AUDIO',n,1,1,480,1400+n*100)),event('DONE',2)]
 }else if(id==='cancel'){
  s.frames=1
  s.events=[event('START'),event('AUDIO',0,1,1,480,1400),event('AUDIO'),event('CANCEL')]
 }else if(id==='limit'){
  s.stop='REPLY';s.frames=100;s.cueMs=800
  s.events=[event('START',100),...Array.from({length:20},(_,i)=>event('AUDIO',100+i*40,1,1,24000)),event('AUDIO',900,1,1,4800),event('DONE',900)]
 }else throw Error('未找到此输入模板')
 s.events.forEach((e,i)=>e.order=i+1)
 return s
}
