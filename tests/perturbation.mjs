import assert from 'node:assert/strict'
import {selection,inputFrom,percent,difference,reason,filters,exportRows} from '../frontend/src/lab/perturbation/model.js'
import {segments,marks} from '../frontend/src/lab/perturbation/timeline.js'

const demo={id:'synthetic',demo:true,durationMs:3600}
const original={id:'private-key',title:'不应导出的题名',durationMs:15000,demo:false}
const form={elements:{kind:{value:'DROP'},rate:{valueAsNumber:0},level:{valueAsNumber:3000},
 seed:{valueAsNumber:42},authorized:{checked:false}}}
assert.ok(selection([]).warning)
assert.ok(selection(Array(9).fill(demo)).warning)
assert.ok(selection([{...original,durationMs:30001}]).warning)
assert.equal(selection([demo]).needsConsent,false)
assert.throws(()=>inputFrom(form,[demo,original]),/权限/)
form.elements.authorized.checked=true
const input=inputFrom(form,[original])
assert.deepEqual(input,{samples:['private-key'],kind:'DROP',seed:42,rate:0,level:0,authorized:true})
assert.equal(inputFrom(form,[demo]).authorized,false)

const ok={lost:0,gained:0,episodes:0,recovered:0}
const row={sample:original.id,title:original.title,changed:'private-digest',aliases:[],a:ok,b:ok,
 frames:100,selected:1,hits:[],common:5,durationMs:2000,lossA:null,lossB:null,delta:null}
assert.equal(percent(null),'—')
assert.equal(percent(12.5),'12.5%')
assert.equal(difference(-10.5),'−10.5')
assert.equal(reason(row),'未触发')
assert.equal(reason({...row,hits:[20],common:0}),'无共同帧')
assert.ok(filters.idle[1](row))
const recovered={...row,hits:[20],a:{...ok,lost:1,episodes:1,recovered:1}}
assert.ok(filters.changed[1](recovered))
assert.ok(filters.recovered[1](recovered))
assert.ok(!filters.pending[1](recovered))
assert.ok(filters.pending[1]({...recovered,b:{...ok,lost:2,episodes:1}}))
const csv=exportRows(input,{requested:1,groups:1,comparable:0,triggered:0,rows:[row]})
assert.doesNotMatch(JSON.stringify(csv),/private-key|private-digest|不应导出的题名/)
assert.match(JSON.stringify(csv),/未触发/)

const intervals=segments([0,20,40,100,120],20,143)
assert.deepEqual(intervals,[{start:0,end:60},{start:100,end:140}])
assert.equal((marks(intervals,143).match(/<rect/g)||[]).length,2)
assert.equal(marks([],180),'')
console.log('通过同源试算的条件与授权、未触发、无共同分母、损失单位、恢复、脱敏导出及命中区间检查。')
