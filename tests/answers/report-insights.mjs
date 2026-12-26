import assert from 'node:assert/strict'
import {inspect,totals,picks} from '../../frontend/src/analysis/insights/outcomes.js'

function trial(a,b,decisionA,decisionB){
 const pair={versions:[]}
 for(const [side,verdict] of [['A',a],['B',b]]){
  pair.versions.push({side,id:side,pair,take:{status:verdict==='ERROR'?'FAILED':'DONE',result:{verdict}},
    scan:{required:true,evidence:verdict!=='ERROR'?'audio':null}})
 }
 const notes={A:{decision:decisionA},B:{decision:decisionB}}
 const d=inspect(pair,notes)
 assert.ok(pair.versions.every(x=>!x.human),'辅助记录不能写入人工意见')
 assert.equal(inspect(pair,null).both,false)
 return d
}
const list=[trial('EARLY','TIMELY','COMPLETE','OFF_TOPIC'),trial('LATE','TIMELY','OFF_TOPIC','UNKNOWN'),
 trial('EARLY','TIMELY','PARTIAL','NECESSARY'),trial('TIMELY','TIMELY','PARTIAL','COMPLETE'),
 trial('TIMELY','ERROR','COMPLETE','COMPLETE')]
const s=totals(list)
assert.equal(s.focus,3)
assert.equal(s.conflict,1)
assert.equal(s.resolved,1)
assert.equal(s.uncertain,1)
assert.equal(s.known,3)
assert.equal(s.both,2)
assert.equal(s.loss,1)
assert.equal(s.gain,2)
assert.equal(s.unheard,2)
assert.equal(list[4].missing,true)
assert.equal(list[4].fixed,false)
assert.ok(picks.loss(list[0])&&picks.focus(list[0]))
console.log('通过：时序改善伴内容退步、未决、执行失败、确认与辅助隔离。')

// 缺失内容证据不能抹去已保存的时序判据。原规则文本未命中也不能伪造时序改善。
const pair={versions:[]}
for(const side of ['A','B']){
 pair.versions.push({side,id:side,pair,take:{status:'DONE',result:{verdict:side==='A'?'EARLY':'TIMELY'}},
  scan:{required:true,action:'REPLY',evidence:side==='A'?'audio':''}})
}
const gap=inspect(pair,null)
assert.ok(gap.fixed&&gap.missing&&gap.pending&&!gap.both)
assert.equal(totals([gap]).uncertain,1)
pair.versions[0].take.result={verdict:'WRONG',firstMs:3000}
assert.equal(inspect(pair,null).fixed,false)
pair.versions[0].take.result.firstMs=3001
assert.equal(inspect(pair,null).a.timed,false)
