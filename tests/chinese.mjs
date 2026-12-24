// 只在已装中文五套的隔离实例运行。回声检查逐段投递、观察长度与录音，不评价模型能力。
import {get,post,register,packet,waitFor,url} from './support/instance.mjs'
import assert from 'node:assert/strict'

const init=await get('bootstrap')
const fixed=init.sets.find(g=>g.id==='cn8')
assert.ok(fixed,'需要已核对的中文八题')
const cases=fixed.samples.map(id=>init.samples.find(x=>x.id===id))
const metadata=cases.map(x=>JSON.parse(x.spec.rule))
const compact=await get('bootstrap?compact=true')
for(const [i,s] of cases.entries()){
 const item=compact.samples.find(x=>x.id===s.id)
 assert.ok(item.title.includes(metadata[i].cn_number))
 assert.equal(item.spec.rule,undefined)
}
assert.deepEqual(metadata.map(x=>x.cn_number),['easy-00101','easy-00401','hum-00001','soul-00156','soul-00594','vcb-01373','vcb-08104','fc-00297'])
assert.deepEqual(cases.map(x=>x.spec.clips.length),[1,1,1,1,1,1,3,1])
for(const [scope,n] of [['candidate',12112],['review',1150],['sample',8],['',13262]]){
 const page=await get('materials?suite=cn5&scope='+scope)
 assert.equal(page.total,n)
 if(scope==='sample')assert.ok(page.rows.every(r=>fixed.samples.includes(r.prepared)))
}
assert.equal((await get('materials?suite=vcb&mode=MULTI')).total,240)
for(const n of ['fc-00002','fc-00050','fc-00071']){
 const list=await get('materials?suite=speechfc&q='+n)
 const row=list.rows.find(x=>x.cnNumber===n)
 assert.ok(row)
 const [item]=await get('materials/group?id='+encodeURIComponent(row.id))
 assert.ok(item.clips[0].ms>120000)
}
const selection={ids:metadata.map(x=>x.id),pairs:true,title:'中文五套 · 快捷题复核',replacements:{}}
const preview=await post('materials/preview',selection)
assert.equal(preview.total,8)
assert.equal(preview.originalClips,10)
assert.equal(preview.missing,0)
const snapshot=await post('materials/prepare',selection)
assert.deepEqual(snapshot.samples,fixed.samples)
assert.equal((await get('bootstrap')).samples.length,init.samples.length)
const target=await register('ECHO','中文原声')
const draft={title:'中文五套 · 本机回声投递核验',targets:[target.id],samples:fixed.samples,mode:'DIRECT',repeats:1}
const job=(await post('jobs',await packet(draft),202)).jobId
let done=-1
const report=await waitFor('jobs/'+job,d=>{
 if(done!==d.finished){done=d.finished;console.log('中文进度',done,d.total,d.status)}
 return !['QUEUED','RUNNING','STOPPING'].includes(d.status)
},3900)
assert.equal(report.finished,8)
assert.equal(report.status,'COMPLETED')
for(const row of report.rows){
 const s=cases.find(c=>c.id===row.sample)
 const r=row.a.result
 assert.equal(row.a.status,'DONE')
 assert.ok(row.a.caller&&row.a.assistant&&row.a.mixed)
 assert.equal(r.events.filter(e=>e.type==='input.clip').length,s.spec.clips.length)
 const w=JSON.parse(s.spec.rule).audio_window
 if(w){
  const end=Math.ceil((w.duration_s+w.tail_s)*1000)
  assert.ok(r.durationMs>=end && r.durationMs<end+20)
  assert.equal(r.turns.length,w.ends.length)
  for(const [i,t] of r.turns.entries())assert.equal(t.endMs,Math.round(1000*w.ends[i]))
 }
 assert.equal(r.matched,null,'回声不产生语义命中')
 for(const audio of [row.a.caller,row.a.assistant]){
  const res=await fetch(url+'api/audio/'+audio,{headers:{Range:'bytes=0-43'}})
  assert.equal(res.status,206);assert.equal(Buffer.from(await res.arrayBuffer()).toString('ascii',0,4),'RIFF')
 }
}
console.log('中文五套通过，八题十段、时序观察、双轨读取和重复选题复用均已验证。')
