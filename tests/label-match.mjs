import assert from 'node:assert/strict'
import {alignByTime,changes} from '../frontend/src/labeling/match.js'
import {changedLetters} from '../frontend/src/shared/text-diff.js'
const part=(startMs,endMs,text='测试')=>({startMs,endMs,text})
const parts=[part(50,400),part(800,1500),part(1550,1800),part(2200,2550),part(9000,10000)]
assert.equal(alignByTime(parts,part(1600,1780)).at,2)
assert.equal(alignByTime(parts,part(882,1800)).at,1)
assert.equal(alignByTime(parts,part(400,800)).count,0)
assert.equal(alignByTime(parts,part(640,780)).at,1)
assert.equal(alignByTime(parts,part(0,35)).at,0)
assert.equal(alignByTime(parts,part(10200,13000)).at,4)
assert.equal(alignByTime([],part(0,50)).count,0)
const report=changes(parts,[part(800,1750),part(120,200),part(230,430),part(2000,2200),part(9150,9850)])
assert.deepEqual(report.matches.map(v=>v.type),['complex','complex','complex','missing','time'])
assert.deepEqual(report.unpaired,[3])
assert.equal(changes(parts,[part(60,420,'别测试')]).matches[0].type,'text')
const x=changedLetters('不知道。','哦，知道。')
assert.deepEqual([...x.left],[0]);assert.deepEqual([...x.right],[0]);assert.ok(x.sensitive)
assert.ok(changedLetters('房间 350','房间 305').sensitive)
assert.ok(!changedLetters('ＥＴＦ？ 价格','Etf价格').changed)
assert.ok(!changedLetters('一😀','一。').changed)
assert.equal(changedLetters('甲'.repeat(4000),'乙'.repeat(4000)).right.size,4000)
assert.deepEqual([...changedLetters('今天天气好','今天的天气好').right],[2])
console.log('通过：按原声时间定位拆并片段、片段缺失、无交集与远端，差异标出否定、数字、异体宽度和长文本')
