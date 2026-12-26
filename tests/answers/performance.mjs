import assert from 'node:assert/strict'
import {performanceStats,performanceTable,preparation,frameEvidence} from '../../frontend/src/analysis/answers/performance.js'

function pair(left,right,reused=false){
 const row={versions:[]}
 for(const [side,ms] of [['A',left],['B',right]]){
  const events=[{type:'realtime.setup',text:'会话设置到就绪 '+ms+' ms，尚未送入客户声音'}]
  if(side==='B')events.push(reused?{type:'realtime.probe.reused',text:'沿用 19230 ms 前的静音自检，本通单独建连'}:
   {type:'realtime.preload',text:'就绪前的独立静音自检 201 ms，已含在会话设置耗时内'})
  row.versions.push({side,pair:row,take:{result:{events}},scan:{assistant:{maxGapMs:side==='B'?1020:0}}})
 }
 return row.versions
}
const [a,b]=pair(934,1162),[c,d]=pair(903,888,true)
assert.deepEqual(performanceStats([a,b,c,d]).diffs,[228,-15])
assert.deepEqual(performanceStats([a,b,c,d]).warm,[-15])
assert.deepEqual(performanceStats([c,b]).diffs,[])
assert.match(performanceTable([a,b,c,d],['A','B']),/中位差 106.5 ms/)
const points=[]
performanceTable([a,b,c,d],['A','B'],(rows,label)=>{points.push([rows,label]);return label})
assert.deepEqual(points.find(([,label])=>label==='1020 ms')[0],[b,d])
const [slow,fast]=pair(0,710,true)
assert.deepEqual(frameEvidence(slow),{frame:null,peak:null,idle:null})
const stat={type:'realtime.frames',text:'收到 8 次帧统计，所报单帧最慢 3120 ms'}
slow.take.result.events.push(stat,{type:'realtime.idle',text:'上通已释放，通话前等待 421 ms'})
assert.deepEqual(frameEvidence(slow),{frame:3120,peak:null,idle:421})
const timings=performanceTable([slow,fast],['A','B'])
assert.match(timings,/1 通 \/ 421 ms/)
assert.match(timings,/3120 ms/)
slow.take.result.events.push(stat)
assert.equal(frameEvidence(slow).frame,null)
const peak={type:'realtime.frame.peak',text:'统计窗口内单帧峰值 1471 ms，首次随第 350 帧上报'}
const entry={type:'realtime.frames',text:'收到 79 次帧统计，所报单帧最慢 122 ms'}
fast.take.result.events.push(entry,peak)
assert.deepEqual(frameEvidence(fast),{frame:1471,peak:1471,idle:null})
assert.match(performanceTable([slow,fast],['A','B']),/1471 ms/)
fast.take.result.events.push(peak)
assert.deepEqual(frameEvidence(fast),{frame:122,peak:null,idle:null})
fast.take.result.events.splice(-2,2,{...peak,text:'统计窗口内单帧峰值 100 ms'})
assert.deepEqual(frameEvidence(fast),{frame:122,peak:100,idle:null})
fast.take.result.events.splice(-1,1,{...peak,text:'统计窗口内单帧峰值 3600001 ms'})
assert.deepEqual(frameEvidence(fast),{frame:122,peak:null,idle:null})
assert.match(performanceTable([c,d],['A','B']),/中位差 -15 ms/)
assert.doesNotMatch(performanceTable([b,d],['B']),/中位差/)
assert.equal(preparation(d).ms,888)
d.take.result.events.push(d.take.result.events[0])
assert.equal(preparation(d).ms,null)
assert.equal(performanceStats([a,b,c,d]).warm.length,0)
assert.equal(performanceTable([{side:'A',pair:{versions:[]},take:{},scan:{}}],['A']),'')
console.log('通过准备耗时配对、自检复用、过滤与缺测回退')
