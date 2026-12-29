#!/usr/bin/env node
// 专项命令仅允许本机实验路由。冻结集合的预期与页面共享，输出中没有原声和题目正文。
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {parseArgs} from 'node:util'
import {writeFile} from 'node:fs/promises'

const allowed=['suite','previous','policy','mode','select','repeats','request','report','build','job','stop']
function load(){
 const {values}=parseArgs({options:Object.fromEntries([...allowed.map(k=>[k,{type:'string'}]),['help',{type:'boolean'}]])})
 if(values.help)return values
 const url=process.env.TEST_URL
 if(!/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-z0-9-]+\/$/.test(url||''))throw Error('请通过 TEST_URL 指定本机工作台入口，包含末尾斜杠')
 if([values.job,values.stop,values.suite,values.previous].filter(Boolean).length!==1)
  throw Error('请选择一个集合、前次任务、查询任务或停止任务')
 for(const name of ['job','stop','suite','previous'])if(values[name]&&!/^[0-9a-f]{32}$/.test(values[name]))throw Error('无效的任务或集合编号')
 return {...values,url}
}
function snapshot(page){
 return {version:1,job:page.job,independentInputs:page.inputs,executions:page.executions,counts:page.counts,
  rows:page.rows.map(r=>{
   const d=r.comparison
   const first=[d?.input,d?.operation,d?.state,d?.write,d?.pcm,d?.result,...(r.checks||[])].filter(Boolean).sort((a,b)=>a.frame-b.frame)[0]??null
   return {position:r.position,column:r.column,round:r.round,id:r.id,input:r.input,baseline:r.baseline,previous:r.previous,
    rules:r.rules,protocol:r.protocol,state:r.state,started:r.started,outcome:r.outcome,first,checks:r.checks,comparison:d,summary:r.summary,fingerprint:r.fingerprint}
  })}
}
function outcome(data){
 const bad=new Set(['FAILED','NEW_FAILURE','PERSISTENT'])
 if(data.rows.some(r=>bad.has(r.outcome)))return 1
 if(data.job.state!=='COMPLETED'||!data.executions||data.rows.some(r=>!['PASSED','UNCHANGED','EXPECTED','RECOVERED','SKIPPED'].includes(r.outcome)))return 2
 return 0
}
async function main(){
 const args=load()
 if(args.help){
  console.log('TEST_URL=http://127.0.0.1:19472/voice-eval/ node deploy/media-regression.mjs --suite 集合修订号 [--build 运行包摘要] [--mode VIRTUAL|LOOP] [--select 1,2] [--repeats 1] [--report 文件]')
  console.log('使用 --previous 任务号 --policy FAILED|RECHECK|RESUME|ALL 重跑，用 --job 任务号 读取或 --stop 任务号 停止。用 --request 指定重复提交号。')
  return
 }
 const headers={Origin:new URL(args.url).origin}
 if(process.env.VOICE_ADMIN_TOKEN)headers['X-Voice-Admin']=process.env.VOICE_ADMIN_TOKEN
 async function call(route,body){
  const res=await fetch(args.url+'api/'+route,{redirect:'error',method:body?'POST':'GET',signal:AbortSignal.timeout(30000),
   headers:body?{...headers,'Content-Type':'application/json'}:headers,body:body?JSON.stringify(body):undefined})
  const value=await res.json()
  if(!res.ok)throw Error(value.message||'接口请求失败 '+res.status)
  return value
 }
 const boot=await call('bootstrap?unified=true&compact=true')
 if(!boot.admin)throw Error('需要本机管理权限')
 headers['X-Voice-Token']=boot.csrf
 let id=args.job||args.stop
 if(args.stop)await call('media/jobs/'+id+'/stop',{})
 if(!id){
  const info=await call('media/info')
  const prior=args.previous?(await call('media/jobs/'+args.previous)).job:null
  const selected=args.select?args.select.split(',').map(Number):[]
  if(selected.some(n=>!Number.isInteger(n)||n<1))throw Error('请指定正整数用例号')
  const input={requestId:args.request||randomUUID(),build:args.build||info.build.digest,mode:args.mode||prior?.mode||'VIRTUAL',
   scenes:[],suite:prior?.suite||args.suite||null,repeats:Number(args.repeats||1),policy:args.policy||(prior?'FAILED':selected.length?'SELECT':'ALL'),
   prior:prior?.id||null,select:selected,capacity:prior?.capacity||0}
  console.error('本机提交号 '+input.requestId)
  id=(await call('media/jobs',input)).id
  console.error('任务 '+id)
 }
 let page
 for(let i=0;i<2600;i++){
  page=await call('media/jobs/'+id)
  if(args.job||!['QUEUED','RUNNING','STOPPING'].includes(page.job.state))break
  await sleep(250)
 }
 const result=snapshot(page)
 const output=JSON.stringify({...result,exit:outcome(result)},null,2)+'\n'
 if(args.report)await writeFile(args.report,output,{mode:0o600,flag:'wx'})
 process.stdout.write(output)
 process.exitCode=outcome(result)
}
main().catch(error=>{console.error(error.message);process.exitCode=3})
