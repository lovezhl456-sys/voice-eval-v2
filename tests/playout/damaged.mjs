// 用手算的原始事件验证投影，避免让两个共用同一计算的页面互相证明。
import assert from 'node:assert/strict'
import {playout} from '../../frontend/src/analysis/playout/evidence.js'

const part=(written,cleared)=>({enqueued:written+cleared,written,cleared,pending:0,inFlight:0})
const reply=(generation,cleared,done=false)=>({
 generation,turn:1,startMs:760,endMs:done?760:null,ended:done,cancelled:!done,cancelMs:done?null:760,
 samples:part(done?160:0,cleared)
})
const clear={ms:760,generation:1,cause:'CANCEL',samples:1600}
const raw={version:1,transport:'FISH',rate:16000,sourceRate:24000,frameSamples:320,
 packets:2,sourceSamples:2640,endMs:6420,cause:'SETTLED',total:part(160,1600),padding:102560,invalidPackets:0,
 rejectedSamples:0,filteredPackets:0,unassigned:part(0,0),anonymousEvents:0,omittedRemovals:0,
 replies:[reply(1,1600),reply(2,0,true)],removals:[clear]}
function project(edit={},result={}){
 const source={durationMs:6420,trace:{observer:'direct',playout:{...raw,...edit}},...result}
 const before=structuredClone(source),view=playout(source)
 assert.deepEqual(source,before)
 return view
}
const ok=project()
assert.equal(ok.endMs,6420)
assert.equal(ok.removals[0].generation,1)
assert.deepEqual(ok.gaps,[])
for(const generation of [undefined,null,0,2,90,129,-3,1.5,'1']){
 const item={...clear,generation}
 if(generation===undefined)delete item.generation
 const v=project({removals:[item]})
 assert.equal(v.removals[0].generation,null)
 assert.ok(v.gaps.some(x=>x.includes('触发')))
 assert.deepEqual(v.total,raw.total)
 assert.equal(v.replies[0].samples.cleared,1600)
}
for(const edit of [{replies:[]},{replies:[raw.replies[0],raw.replies[0]]},{removals:[{...clear,ms:740}]}]){
 const v=project(edit)
 assert.equal(v.removals[0].generation,null)
 assert.ok(v.gaps.length)
}
console.log('R0/R1/R2 正常、缺失、错误关联、代次过限和未取消的触发者')
for(const endMs of [null,undefined,6419,6400,0,6420.5,-20,'6420',Infinity,6440]){
 const v=project({endMs})
 assert.equal(v.endMs,null)
 assert.ok(v.gaps.some(x=>x.includes('截止')))
 assert.equal(v.removals[0].samples,1600)
 assert.equal(v.replies[1].samples.written,160)
 assert.equal(v.sourceSamples,2640)
}
for(const cause of ['STOPPED','ERROR']){
 const prefix={cause,endMs:6400,padding:102240}
 assert.equal(project(prefix).endMs,6400)
 assert.equal(project({...prefix,padding:102560}).endMs,null)
 assert.equal(project({...prefix,endMs:6440,padding:102880}).endMs,null)
 const none=project({cause,endMs:0,total:part(0,0),packets:0,sourceSamples:0,padding:0,replies:[],removals:[]},{durationMs:20})
 assert.equal(none.endMs,0);assert.equal(none.total.written,0)
 assert.ok(none.gaps.length)
}
assert.equal(playout({durationMs:6420,events:[{ms:6419,type:'label.capture.LIMIT'}]}).endMs,null)
console.log('R3/R4 非整帧、缺值、矛盾轨长、异常前缀及真零帧')
const one=reply(1,800,true),two=reply(2,800)
const shared=project({replies:[one,two],removals:[{...clear,generation:2},{...clear,generation:2,samples:0}]})
assert.deepEqual(shared.gaps,[]);assert.deepEqual(shared.removals.map(c=>c.generation),[2,2])
assert.deepEqual(shared.replies.map(r=>r.samples.cleared),[800,800])
const late=project({replies:[{...raw.replies[0],ended:true,endMs:740,startMs:720},raw.replies[1]]})
assert.equal(late.removals[0].generation,1)
assert.equal(late.replies[0].endMs,740)
const omitted=project({omittedRemovals:65})
assert.ok(omitted.gaps.length);assert.equal(omitted.total.cleared,1600)
assert.deepEqual(project(),ok)
console.log('R5/R6 跨代清除、重复零清除、完成后撤回、遗漏和重新读回')
