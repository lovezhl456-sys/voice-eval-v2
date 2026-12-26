import assert from 'node:assert/strict'
import {queues,filterCategories,endAnchor,alignedPoint,eventCues} from '../../frontend/src/analysis/answers/queue.js'
import {markReview,resumeReview,previous,remember} from '../../frontend/src/analysis/answers/position.js'

function side(version,extra={}){
 const scan={sample:'record',source:{id:'source',version:1,index:2,fromMs:50,toMs:1550},required:true,action:'REPLY',
  customer:{lastMs:900},assistant:{firstMs:1100,maxGapMs:0},durationMs:2400,clipMs:1500,evidence:'original',channel:'BOTH'}
 return {side:version,scan,take:{result:{verdict:'TIMELY',events:[]}},...extra}
}
function pair(...versions){
 const item={versions}
 for(const v of versions)v.pair=item
 return item
}
const a=side('A'),b=side('B')
pair(a,b)
const [risk,rest,disputed,fixes]=queues.map(q=>q[2])
assert.equal(rest(a),true)
assert.equal(risk(a),false)
b.take.result.verdict='SILENT'
b.take.result.events=[{type:'realtime.gate.revoked',ms:830},{type:'realtime.gate.open',ms:5500}]
assert.equal(risk(a),true)
assert.equal(risk(b),true)
assert.equal(rest(a),false)
assert.equal(fixes(a),true)
assert.equal(eventCues(b).length,2)
assert.equal(eventCues(b)[0].label,'撤回待播')
assert.equal(!!disputed(a),false)
b.conflict=true
assert.equal(disputed(a),true)
b.conflict=false
b.scan.evidence=null
assert.equal(disputed(a),true)
assert.equal(alignedPoint(a,b,1220),null)
b.scan.evidence='valid'
assert.equal(alignedPoint(a,b,1150),1150)
b.scan.customer.lastMs=920
assert.equal(alignedPoint(a,b,1150),1170)
assert.equal(alignedPoint(a,b,2390),null)
assert.equal(alignedPoint(b,a,10),null)
b.scan.source.index++
assert.equal(alignedPoint(a,b,1150),null)
b.scan.source.index--
b.scan.source.fromMs=10
assert.equal(alignedPoint(a,b,1150),null)
const x=side('A'),y=side('B')
pair(x,y)
x.scan.action=y.scan.action='WAIT'
assert.equal(endAnchor(x),null)
assert.equal(alignedPoint(x,y,900),null)
assert.equal(alignedPoint(a,x,500),null)
const conditions=[...queues,['longGap','回答中途空白'],['partial','疑似漏答'],['DIRECT','初筛 · 回应了问题']]
assert.equal([...filterCategories(conditions).values()].flat().length,conditions.length)
assert.equal(filterCategories(conditions,'空白').get('录音与性能')[0][0],'longGap')
assert.equal(filterCategories(conditions,'不应命中').size,0)
const store=new Map()
globalThis.location={pathname:'/voice-eval/'}
globalThis.sessionStorage={setItem:(key,v)=>store.set(key,v),getItem:key=>store.get(key)}
assert.equal(resumeReview(),null)
markReview('jobA','C','takeB',1,'restQueue','A')
assert.equal(resumeReview().route,'labels/answers/jobA~C~takeB~1')
remember('memory',{id:'a',query:'隐私关键词',ms:1300,lane:'mixed',rate:1.5})
assert(![...store.values()].some(v=>v.includes('隐私关键词')))
assert.equal(previous('memory').query,'隐私关键词')
assert.equal(previous('memory').rate,1.5)
markReview('jobA','C','../x',1,'restQueue','A')
assert.equal(resumeReview(),null)
console.log('通过：成对风险、余项、分歧、修复、筛选分类、同源对齐、越界定位与复听恢复')

const {auditSample}=await import('../../frontend/src/analysis/answers/queue.js')
const items=Array.from({length:8},()=>pair(side('A'),side('B'))).flatMap(x=>x.versions)
items[0].human=items[1].human={decision:'COMPLETE'}
items.at(-2).scan.action=items.at(-1).scan.action='WAIT'
const selected=auditSample(items,5,()=>0)
assert.equal(selected.length,10)
assert(!selected.includes(items[0]))
assert(selected.includes(items.at(-1)))
assert.equal(auditSample([],5).length,0)
