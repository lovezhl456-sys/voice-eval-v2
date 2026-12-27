import assert from 'node:assert/strict'
import {complete,get,packet,post,register,sample,seed} from '../support/instance.mjs'

const [case1,a,b]=await Promise.all([sample(),register('ECHO','复核甲'),register('ECHO','复核乙')])
const input={title:'实播证据 '+seed,mode:'DIRECT',samples:[case1.id],targets:[a.id,b.id],repeats:1}
const id=(await post('jobs',await packet(input),202)).jobId
const job=await complete(id)
assert.equal(job.status,'COMPLETED')
const [left,right]=[job.rows[0].a.id,job.rows[0].b.id]
const body=(ids,detail=false)=>({ids,measure:true,detail})
const read=(ids,detail=false)=>post('inspections/read',body(ids,detail))
const data=await read([left,right])
assert.equal(data[0].eligible,true)
assert.equal(data[0].scan.turns.length,1)
assert.ok(data[0].scan.turns[0].voiceMs>data[0].scan.turns[0].endMs)
assert.equal(data[0].scan.quality.audioOnly,true)
assert.equal(data[0].tasks.length,0)
await post('inspections/read',body([left,left]),400)
await post('inspections/read',body([left,right],true),400)
await post('inspections/read',body(['not-a-run']),400)
await post('inspections/start',{selection:{step:'JUDGE',runs:[left]},signature:'x',confirmText:false},400)
await post('inspections/preview',{step:'ALL',runs:[left]},400)
const pin={run:left,stamp:data[0].stamp,turn:1}
const rubric={intent:'确认转述',subject:'本轮话语',conditions:'保持内容',withdrawn:'',key:'复述',allowClarify:false}
const add={...pin,version:0,rubric}
assert.equal(await post('inspections/rubric',add),1)
await post('inspections/rubric',add,400)
const ratings=Object.fromEntries(['intent','subject','conditions','coverage','grounding','context','clarification','correction'].map(k=>[k,'YES']))
const value={outcome:'DIRECT',reviewer:'合成用例核对',reason:'仅用于回归的合成信号',ratings,seconds:15,
 sampleGroup:'MANUAL',rubricVersion:1,usefulMs:null,keyMs:null,playback:'UNKNOWN'}
const mark={...pin,version:0,source:'',judge:'',value}
await post('inspections/review',{...mark,stamp:'stale'},400)
await post('inspections/review',{...mark,turn:2},400)
await post('inspections/review',{...mark,value:{...value,sampleGroup:'CONTROL'}},400)
await post('inspections/review',{...mark,value:{...value,ratings:{...ratings,subject:'NA'}}},400)
await post('inspections/review',{...mark,value:{...value,outcome:'CLARIFY'}},400)
await post('inspections/review',{...mark,value:{...value,usefulMs:1}},400)
const both=await Promise.allSettled([post('inspections/review',mark),post('inspections/review',mark)])
assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
await post('inspections/review',mark,400)
const states=await read([right,left])
assert.equal(states[0].rubrics[0].revision,1)
assert.equal(states[0].opinions.length,0)
assert.equal(states[1].opinions[0].value.reason,value.reason)
const scope={job:id,slot:'A',candidate:'B',baseline:''}
const first=await post('inspections/snapshot/preview',scope)
assert.equal(first.current.count.reviewed,1)
assert.equal(first.current.count.timed,0)
assert.equal(first.current.count.p95,null)
const req={scope,revision:first.revision,title:'证据基线 '+seed}
const saved=await post('inspections/snapshot',req)
assert.equal(await post('inspections/rubric',{...add,version:1,rubric:{...rubric,conditions:'改版'}}),2)
await post('inspections/snapshot',req,409)
const after=await post('inspections/snapshot/preview',scope)
assert.equal(after.current.count.reviewed,0)
assert.notEqual(first.revision,after.revision)
assert.equal((await get('inspections/snapshots?job='+id))[0].id,saved.id)
const again=await get('inspections/snapshot/'+saved.id)
assert.deepEqual(first,again)
for(const text of [value.reason,value.reviewer,rubric.intent])assert.ok(!JSON.stringify(again).includes(text))
const [history]=await read([left],true)
assert.equal(history.opinions.length,1)
assert.deepEqual(history.rubrics.map(r=>r.revision),[2,1])
assert.equal((await get('inspections/history?job='+id)).attempts.length,2)
assert.deepEqual((await get('jobs/'+id)).rows,job.rows)
console.log('通过双轨读取、越权预防、并发修订、同题共用要点、快照重读与原报告保持。')
