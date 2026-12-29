import assert from 'node:assert/strict'
import {playout,duration,replyText,causeText} from '../../frontend/src/analysis/playout/evidence.js'

const original={durationMs:22000,verdict:'TIMELY',events:[{type:'label.capture.LIMIT',ms:22000}],
 trace:{observer:'direct',points:[{stage:'capture',event:'truncated',ms:22000}]}}
const blank={enqueued:0,written:0,cleared:0,pending:0,inFlight:0}
const normal={enqueued:323200,written:320000,cleared:0,pending:3200,inFlight:0}
const row={turn:1,generation:1,startMs:2000,endMs:21980,ended:true,cancelled:false,samples:normal}
const data={version:1,transport:'STREAM',rate:16000,sourceRate:24000,frameSamples:320,endMs:22000,cause:'LIMIT',
 sourceSamples:484800,packets:1000,padding:32000,total:normal,invalidPackets:0,filteredPackets:0,rejectedSamples:0,
 replies:[row],unassigned:blank,removals:[],omittedRemovals:0,anonymousEvents:0}
const make=(over={},trace={},result={})=>({...original,...result,trace:{...original.trace,...trace,playout:{...data,...over}}})
const b=playout(make())
assert.equal(duration(b.total.pending),'200 ms')
assert.equal(duration(1),'0.0625 ms')
assert.equal(b.response,'ENDED')
assert.equal(b.responseMs,21980)
assert.deepEqual(b.gaps,[])
const empty={...normal,enqueued:320000,pending:0}
const a={total:empty,sourceSamples:480000,replies:[{...row,samples:empty}]}
assert.equal(playout(make(a)).total.pending,0)
const c=playout(make({...a,replies:[{...row,samples:empty,ended:false,endMs:null}]}))
assert.equal(c.response,'UNSEEN')
assert.match(replyText(c),/未观察到/)
assert.equal(c.responseMs,null)
assert.equal(c.total.pending,0)
assert.equal(playout(make({replies:[{...row,endMs:0}]})).responseMs,0)
const dropped=playout(make({},{dropped:1}))
assert.ok(dropped.gaps.length&&dropped.total.pending===3200)
console.log('H01 有独立计量且追踪缺失时保留可证样点和警告')
const old=playout(original)
assert.equal(old.total,null)
assert.equal(old.response,'UNKNOWN')
assert.equal(old.endMs,22000)
assert.equal(old.cause,'LIMIT')
assert.match(causeText(old),/上限/)
assert.equal(old.gaps.length,1)
assert.equal(playout({}).total,null)
console.log('H02 历史上限与截尾仅作一份依据，未知不补 0')
for(const change of [{version:9},{total:null},{total:{...normal,cleared:null}},{total:{...normal,pending:-1}},
 {total:{...normal,pending:3199}},{rate:24000},{sourceSamples:3000},{sourceSamples:4848000},{padding:0},{endMs:21980}]){
 const result=make(change)
 const before=JSON.stringify(result)
 const view=playout(result)
 assert.equal(view.total,null,JSON.stringify(change))
 assert.ok(view.gaps.length)
 assert.equal(JSON.stringify(result),before)
}
for(const change of [{replies:null},{replies:[row,row]},{removals:null},{packets:null},{omittedRemovals:1}]){
 const view=playout(make(change))
 assert.ok(view.gaps.length)
 assert.equal(view.total.pending,3200)
}
console.log('H03 缺字段、版本不兼容、样点相差 1、来源错误和部分证据缺失均可见')
for(const observer of ['sip','inbound','loopback','asr']){
 assert.equal(playout(make({},{observer})).total,null)
 assert.match(playout({trace:{observer}}).gaps[0],/未测量/)
}
console.log('H04 电话与其他来源不能借用直连队列')
const clocks=[{stage:'response',event:'end',clock:'gateway',valueMs:800000,monoUs:111,ms:500,status:'reported'}]
assert.deepEqual(playout(make({},{points:clocks})),b)
assert.deepEqual(playout(make({},{points:[{...clocks[0],valueMs:1,monoUs:80000000}]})),b)
assert.equal(playout({trace:{points:clocks}}).responseMs,null)
console.log('H05 改变网关时间原点及本机单调时钟原点不会改变媒体截止或伪造耗时')
const privateId='DO_NOT_EXPORT_ME'
const safe=playout(make({privateId,replies:[{...row,privateId}],total:{...normal,privateId}},{privateId},{heard:privateId,answer:privateId}))
assert.deepEqual(safe,b)
assert.ok(!JSON.stringify(playout(make({transport:privateId}))).includes(privateId))
console.log('H06 新增诊断白名单无回复标识、原文与地址')
