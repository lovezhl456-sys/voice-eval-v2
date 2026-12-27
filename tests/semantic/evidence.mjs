import assert from 'node:assert/strict'
import {summarize,rank,extraGroups,gaps} from '../../frontend/src/labeling/semantic/evidence.js'

function row(hint='',missing=[],reply=true){
 return {source:{pin:{index:0},reply,request:{fromMs:100,toMs:1300},preview:{action:'REPLY'},coverage:{hints:hint?[{region:hint}]:[]}},
   task:{state:'DONE',suggestion:{draft:{gap:''},missing}},versions:[]}
}
const both=row('PARTIAL',['key']),signal=row('INSIDE',[],false),gap=row('', ['subject'])
const done=row('INSIDE');done.versions=[{revision:1}]
const no=row();no.task=null
const ok=row('OUTSIDE')
const data=[both,signal,gap,done,no,ok]
assert.deepEqual(summarize(data),{total:6,waiting:5,approved:1,source:2,gap:2,drafted:5,missingKey:1,overlap:1,urgent:3,normal:1,audioMs:3600})
assert.equal(data.filter(extraGroups.replies[1]).length,2)
assert.equal(data.filter(extraGroups.normal[1])[0],ok)
assert.equal([...data].sort((a,b)=>rank(a)-rank(b))[0],both)
const wait=row()
wait.source.preview={action:'WAIT',endMs:450}
wait.source.passages=[{startMs:100,index:0},{startMs:550,index:1}]
wait.task.suggestion.anchors={intent:[{index:0}]}
assert.equal(gaps(wait).length,1)
wait.task.suggestion.anchors.conditions=[{index:1}]
assert.equal(gaps(wait).length,0)
console.log('语义工作量通过。重叠去重、按实答分流、未生成与已签署分开、选区时长和续说证据。')
