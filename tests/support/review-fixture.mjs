import {get,post,seed,waitFor} from './instance.mjs'
import {randomUUID} from 'node:crypto'
import tone from './tone.cjs'

export const quality='labels/quality/'
export const labelPath=id=>'labels/'+id
export const baseReview={startMs:200,endMs:1700,words:[],intent:'turn',tail:'hold',text:'确认原话',status:'timing',notes:''}
export async function material(split='evaluation',scene='自测'+seed,speaker='',same=null,allowed=false){
 const f=new FormData()
 for(const [k,v] of Object.entries({name:'质检'+seed,title:'独立样本 '+seed,lang:'zh',assignee:'复核',rights:'隔离测试',
   quality:'clear',scene,speaker,split,allowed}))f.set(k,String(v))
 const a=tone(same??.07+parseInt(randomUUID().slice(0,8),16)/4294967296*.18)
 const pcm=a.subarray(44)
 const wave=Buffer.concat([a.subarray(0,44),Buffer.alloc(200*32),pcm,pcm,pcm,Buffer.alloc(600*32)])
 wave.writeUInt32LE(wave.length-8,4);wave.writeUInt32LE(wave.length-44,40)
 f.set('customer',new Blob([wave]),'input.wav')
 return (await post('labels/tracks',f)).ids[0]
}
export async function predict(ids){
 const req={engine:'basic',requestId:randomUUID(),entries:ids.map(id=>({id,version:1}))}
 await post('labels/prelabel',req)
 await waitFor('labels/prelabel',r=>ids.every(id=>r.tasks.some(t=>t.annotation===id&&t.state==='COMPLETED')),650)
}
export const createRound=(id,version,subject='TURN',index=null,stratum='ANY')=>({
 title:'单项抽审 '+seed,subject,stratum,count:1,entries:[{id,version,index}],requestId:randomUUID()})
export const seats=id=>post(quality+'rounds/'+id+'/links',{})
export const round=id=>get(quality+'rounds/'+id)
export const desk=(code,reviewer,status=200)=>post(quality+'desk',{code,reviewer},status)
export const vote=(req,code,reviewer,choice,status=200)=>post(quality+'desk',{
 code,reviewer,item:req.item,stage:req.stage,receipt:req.receipt,choice,elapsed:450},status)
