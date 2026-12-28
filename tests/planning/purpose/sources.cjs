// 只在隔离库创建合成来源。再次评测和已知来源集按需读取，不能把历史自动写成执行基线。
const assert=require('node:assert/strict')
const {desk}=require('../desk.cjs')
const tone=require('../../support/tone.cjs')
async function run(){
 const {sample,register,seed,post,packet,complete}=await import('../../support/instance.mjs')
 const targets=[]
 for(const k of ['A','B','C'])targets.push((await register('ECHO','来源 '+k)).id)
 const samples=[(await sample(tone(.24713))).id]
 const input={title:'标题不含版本 '+seed,samples,targets,mode:'DIRECT',repeats:1}
 const {jobId}=await post('jobs',await packet(input),202)
 await complete(jobId)
 const group=await post('sets',{name:'横向核对 '+seed,samples,source:jobId})
 const {p,q,act,draft,nav,ready,errors,sent,previews,close}=await desk()
 const calls=[]
 p.on('request',r=>{if(r.url().includes('/api/plan/reference?'))calls.push(new URL(r.url()).searchParams.get('job'))})
 const open=async()=>{
  await q('#purpose [data-toggle]').click()
  await ready('#purpose[data-status=ready]')
  assert.equal(await q('#purpose-reference').inputValue(),jobId)
  assert.ok(!(await draft()).basis)
 }
 try{
  await nav('report/'+jobId+'/all?vs=C','[data-act=repeat]')
  await act('repeat').click();await ready('#jobName')
  assert.deepEqual((await draft()).targets,targets)
  assert.deepEqual(calls,[])
  await open()
  assert.equal(await q('#purpose-candidate').inputValue(),'C')
  assert.equal(await q('#purpose-side').inputValue(),'b')
  assert.equal(await q('#purpose-versus').inputValue(),'C')
  assert.deepEqual(calls,[jobId])
  p.once('dialog',d=>d.accept())
  await act('clearDraft').click()
  await p.waitForFunction(()=>document.querySelector('#jobName').value==='')
  await act('use:'+group.id).click();await ready('#planSelection')
  assert.deepEqual(calls,[jobId])
  await open()
  assert.deepEqual(calls,[jobId,jobId])
  assert.deepEqual((await draft()).targets,[])
  assert.deepEqual([errors,sent,previews],[[],[],[]])
  console.log('PASS 再次评测保留原候选 C；来源集按需读取，未自动选版本、写执行基线或调用正式预检。')
 }finally{await close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
