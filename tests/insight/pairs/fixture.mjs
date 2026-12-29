// 本地零费测试。仅使用合成音频、回环固定应答和空白隔离库。
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {get,post,seed,register,packet,complete} from '../../support/instance.mjs'
import tone from '../../support/tone.cjs'
import {timingPoint,trackForm} from '../../support/label-fixture.mjs'

export const rubric={intent:'查询可用时间',subject:'',key:'周末',withdrawn:'',conditions:'',forbidden:'',allowClarify:true}
export async function sample(i,expected='',mode='SINGLE'){
 const data=new FormData()
 data.set('title','合成题 '+i+' · '+seed)
 data.set('mode',mode);data.set('expected',expected)
 for(let j=0;j<(mode==='MULTI'?2:1);j++){
  const pitch=.12+parseInt(randomUUID().slice(0,8),16)/4294967296*.09
  data.append('files',new Blob([tone(pitch)]),'test.wav')
 }
 return (await post('samples',data)).id
}
export async function collect(samples,targets,repeats=1,options={}){
 const input={title:'双侧补证 '+seed,mode:'DIRECT',targets,samples,repeats,...options}
 const {jobId}=await post('jobs',{...await packet(input),budget:0},202)
 const job=await complete(jobId)
 assert.equal(job.status,'COMPLETED')
 return job
}
export async function five(){
 const output=tone(.218)
 const server=createServer((req,res)=>{
  req.resume()
  if(req.url==='/tts'){res.setHeader('Content-Type','audio/wav');return res.end(output)}
  res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify({text:req.url==='/asr'?'只看周末':'周末有空位'}))
 })
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 try{
  const base='http://127.0.0.1:'+server.address().port
  const config={asr:base+'/asr',answer:base+'/answer',tts:base+'/tts',reserve:0,model:'isolated'}
  const targets=await Promise.all(['A','B'].map(x=>register('CASCADE','合成本机 '+x,config)))
  const items=[]
  for(let i=1;i<=5;i++)items.push(await sample(i,i<=2?'周末':''))
  const job=await collect(items,targets.map(x=>x.id))
  assert.deepEqual(job.scopeAnalysis.columns[1].items.map(x=>x.change!=='不可判'),[true,true,false,false,false])
  return job
 }finally{server.close()}
}
export async function label(){
 const id=(await post('labels/tracks',trackForm('合成改口 '+seed))).ids[0]
 await post('labels/'+id,{version:1,index:0,action:'WAIT',untilMs:1300,item:{...timingPoint,text:'查询乙的价格'}})
 const extra={...timingPoint,startMs:1300,endMs:1800,text:'改为查询甲，只看周末',tail:'complete',status:'pending'}
 await post('labels/'+id,{version:2,index:1,item:extra,action:''})
 const [choice]=await post('labels/batch-cases/preview',{purpose:'timing',entries:[{id,version:3}],requireReply:true})
 const [made]=await post('labels/batch-cases',[{id,data:{request:choice.request,signature:choice.preview.signature}}])
 assert.ok(made.sample)
 return {id,sample:made.sample,extra}
}
export async function state(run,detail=true){
 const [s]=await post('inspections/read',{ids:[run],measure:true,detail})
 assert.equal(s.run,run)
 return s
}
export async function define(job,n,turn=1,version=0,rule=rubric){
 const {run,stamp}=await state(job.rows[n-1].a.id)
 return post('inspections/rubric',{run,stamp,turn,version,rubric:rule})
}
export async function mark(run,outcome,turn=1){
 const s=await state(run)
 const ratings=Object.fromEntries(['intent','subject','conditions','correction','context','coverage','clarification','grounding']
  .map(k=>[k,k==='subject'&&outcome==='OFF_TOPIC'?'NO':'YES']))
 const value={outcome,ratings,usefulMs:null,keyMs:null,reason:'隔离样本',reviewer:'合成人员',sampleGroup:'MANUAL',seconds:5,
  playback:'UNKNOWN',rubricVersion:s.rubrics.find(x=>x.turn===turn)?.revision||0}
 return post('inspections/review',{run,stamp:s.stamp,turn,source:'',judge:'',version:s.opinions.find(x=>x.turn===turn)?.revision||0,value})
}
export const snapshot=(job,candidate='B')=>post('inspections/snapshot/preview',{job:job.id,candidate,slot:'A',baseline:''})
export const pairs=job=>post('inspections/pairs',job.rows.flatMap(row=>[row.a.id,row.b.id]))
