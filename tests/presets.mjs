import {get,post,register,packet,waitFor} from './support/instance.mjs'
import assert from 'node:assert/strict'
const init=await get('bootstrap')
const important=init.sets.find(s=>s.id==='important')
assert.ok(important,'仅用于已经导入固定 120 题的隔离测试库')
assert.deepEqual(important.samples.map(id=>init.samples.find(x=>x.id===id).originalNo),[4,64,89,114,52,111,62,99,34,97,108,73,113,10,104,30])
const echo=await register('ECHO','关键复测')
const draft={title:'重要修改 16 题 · 本机回声核验',targets:[echo.id],samples:important.samples,mode:'DIRECT',repeats:1}
const id=(await post('jobs',await packet(draft),202)).jobId
let completed=-1
const report=await waitFor('jobs/'+id,job=>{
 if(job.finished!==completed){
  completed=job.finished
  console.log('已处理',completed,'/',job.total,job.status)
 }
 return !['QUEUED','RUNNING','STOPPING'].includes(job.status)
},12000)
console.log('有录音',report.rows.filter(x=>x.a?.caller&&x.a?.assistant).length,'失败题号',report.rows.filter(x=>x.a?.status!=='DONE').map(x=>[x.originalNo,x.a?.result?.error]))
assert.equal(report.finished,16)
assert.equal(report.status,'COMPLETED')
for(const row of report.rows){
 const item=init.samples.find(x=>x.id===row.sample)
 assert.equal(row.a.result.events.filter(e=>e.type==='input.clip').length,item.spec.clips.length,'原题 '+row.originalNo+' 投递段数')
}
console.log('通过：16 题输入指纹与顺序、逐段投递及音轨留存。只验证传输和回放，不计算实际语音模型效果。')
