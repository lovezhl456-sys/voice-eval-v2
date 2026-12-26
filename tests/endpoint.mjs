// 全部使用内存夹具。判停模拟既不提交策略，也不需要加载音频和模型。
import assert from 'node:assert/strict'
import {normalize,validate,grid,outcome,best,evaluate,front} from '../frontend/src/analysis/endpoint/policies.js'
import {observations,stats} from '../frontend/src/analysis/endpoint/observed.js'

const pause={sample:'p',kind:'pause',originMs:1200,durationMs:300,clip:1,lang:'zh',source:'manual'}
const end={...pause,sample:'e',kind:'end',durationMs:0,clip:2}
const more={...end,sample:'f',clip:3}
const data=[pause,end,more]
const {windows}=normalize(data)
assert.equal(normalize([...data,{...pause,sample:'reused'}]).windows.length,3)
assert.equal(normalize([...data,{...pause,durationMs:290}]).windows.length,2)
assert.equal(normalize([pause,{...pause,kind:'end'}]).conflicts,2)
const series=(r,probabilities)=>({sample:r.sample,originMs:r.originMs,kind:r.kind,
 frames:probabilities.map((p,i)=>[(i+1)*50,(i+1)*50,p])})
const pack={version:1,detector:'本地合成检查',stepMs:50,causal:true,job:'sample',rows:[
 series(pause,[.2,.9,.1,.2,.1]),series(end,[.1,.1,.8,.4,.1,.1,.1]),series(more,[.1,.1,.1,.1,.1,.1,.1])]}
const scores=validate(pack,'sample',windows)
assert.equal(scores.ceiling,350)
const point={min:100,threshold:.7,timeout:300}
assert.deepEqual(evaluate(windows,point,scores),{
 ...point,cuts:1,pauses:1,ends:2,forced:0,timeouts:1,wait:225,rate:100
})
assert.deepEqual(outcome(pause,{...point,min:150},scores),{at:null,trigger:'continue',cut:false})
assert.deepEqual(outcome(pause,{...point,min:150,timeout:250},scores),{at:250,trigger:'timeout',cut:true})
assert.deepEqual(outcome(end,{...point,timeout:150},scores),{at:150,trigger:'score',cut:false})
assert.deepEqual(outcome(pause,{timeout:300}),{at:null,trigger:'continue',cut:false})
assert.equal(outcome(pause,{timeout:299}).trigger,'timeout')
assert.equal(outcome(end,{timeout:300}).at,300)
const rules=grid(windows)
assert.equal(best(rules,'wait',100).rate,100)
assert.equal(best(rules,'rate',0).wait,300)
assert.equal(best(rules,'wait',50),null)
assert.equal(best(rules,'rate',NaN),null)
assert.equal(best(grid([end]),'rate',10),null)
assert.equal(best(grid([pause]),'wait',300),null)
const points=grid(windows,scores)
assert.ok(points.every(p=>p.timeout<=350&&p.min<p.timeout))
for(const p of front(points)){
 assert.ok(points.includes(p))
 assert.ok(!points.some(other=>other.wait<=p.wait&&other.rate<p.rate))
}
for(const invalidate of [
 d=>{d.rows[0].sample=['p']},d=>{d.rows[0].kind=['pause']},d=>{d.stepMs=49},
 d=>{d.detector='  '},d=>{d.detector='x'.repeat(129)},d=>{d.rows[1].frames[0][2]='0.1'},
 d=>{d.causal=false},d=>{d.job='other'},d=>{d.rows[0].originMs++},
 d=>{d.rows[0].frames[0][1]++},d=>{d.rows[0].frames[0][2]=1.05},
 d=>{d.rows[0].frames.splice(1,1)},d=>{d.rows[2].frames[4][1]=1},
 d=>{d.rows.push(d.rows[0])},d=>{d.rows.pop()}
]){
 const bad=structuredClone(pack);invalidate(bad)
 assert.throws(()=>validate(bad,'sample',windows))
}
const clipped=structuredClone(pack);clipped.rows[0].frames.pop()
assert.equal(validate(clipped,'sample',windows).ceiling,200)

// 逐点慢算作对照。覆盖所有步长、阈值、最短静音、超时和不落在整帧上的续说边界。
for(const step of [10,20,25,50,100]){
 const group=normalize([pause,end,more,{...pause,sample:'q',clip:4,durationMs:1287}]).windows
 const rows=group.map((w,index)=>{
  const last=w.kind==='end'?3000:w.durationMs-1
  const frames=Array.from({length:Math.floor(last/step)},(_,i)=>{
   const time=(i+1)*step
   return [time,time,index===2?0:((i*17+index*23)%101)/100]
  })
  return {sample:w.sample,kind:w.kind,originMs:w.originMs,frames}
 })
 const scores=validate({...pack,rows,stepMs:step},'sample',group)
 const measured=grid(group,scores)
 for(const {min,threshold,timeout,...counts} of measured){
  const policy={min,threshold,timeout}
  assert.deepEqual(evaluate(group,policy,scores),{...policy,...counts})
 }
 const line=front(measured)
 for(const [axis,max] of [['wait',50],['wait',300],['wait',600],['rate',0],['rate',5],['rate',100]]){
  assert.equal(best(line,axis,max),best(measured,axis,max))
 }
}
function take(verdict,waitMs,gate=false,offset=1000){
 return {status:'DONE',assistant:'audio',result:{verdict,
  turns:waitMs==null?[]:[{endMs:offset,voiceMs:offset+waitMs,waitMs}],
  events:gate?[{type:'realtime.detected'},{type:'realtime.gate.withdrawn'}]:[]}}
}
const job={paired:true,rows:[
 {sample:'p',a:take('EARLY',null),b:take('TIMELY',800,true)},
 {sample:'e',a:take('LATE',3400),b:take('TIMELY',400)},
 {sample:'e',a:take('TIMELY',200),b:take('SILENT',null,true)},
 {sample:'f',a:take('TIMELY',300),b:take('TIMELY',400,false,2000)},
 {sample:'f',a:take('TIMELY',300),b:{status:'FAILED'}},
 {sample:'f',a:take('REVIEW',null),b:take('EARLY',-300)},
 {sample:'e',a:take('TIMELY',400),b:take('TIMELY',600)}
]}
const observed=observations(job,data)
assert.deepEqual(stats(observed,'a'),{n:5,early:1,silent:0,late:1,gate:0,short:2,rate:20,delayN:2,wait:1900})
assert.deepEqual(stats(observed,'b'),{n:5,early:0,silent:1,late:0,gate:2,short:2,rate:0,delayN:2,wait:500})
assert.equal(stats([],'a').wait,null)
assert.equal(stats([],'a').rate,null)
assert.equal(observed[0].b.early,false)
assert.equal(observed[3].after,false)
assert.equal(observed[5].common,false)
const missing=observations({paired:true,rows:[{sample:'e',a:take('TIMELY',300),b:null}]},data)
assert.equal(stats(missing,'a').rate,null)
const legacy=observations({paired:false,rows:[{sample:'p',a:take('SILENT',null)}]},[{...pause,source:'record'}])
assert.equal(legacy[0].auto,false)
assert.equal(stats(legacy,'a').wait,null)
const unavailable=observations({paired:false,rows:[{sample:'p',a:{...take('SILENT',null),assistant:false}}]},data)
assert.equal(stats(unavailable,'a').rate,null)
console.log('通过：冻结窗口去重、端点误截、分数与超时、停顿边界、双预算、不可达、无未来帧、撤回与实播分列、共同首声。')
