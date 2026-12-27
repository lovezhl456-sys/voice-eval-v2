import assert from 'node:assert/strict'
import {sources,aggregate,languageName} from '../../frontend/src/catalog/benchmark-sources.js'
import {familyName} from '../../frontend/src/catalog/benchmark-groups.js'

const ids='audiofc audiomc easyturn entity eot fdb fdbzh hallufdb humdial seatau speechfc tauvoice vcb'
assert.equal(Object.keys(sources).sort().join(' '),ids)
for(const s of Object.values(sources)){
 assert.match(s.url,/^https:\/\/(huggingface\.co\/datasets|github\.com)\//)
 assert.ok(s.url.endsWith(s.repo)&&s.summary&&s.detail)
}
const row={suite:'vcb',family:'real_scenario/accent',lang:'zh',revision:'r1',n:5,audio:5,clips:9,recording:'真人',review:1}
const groups=aggregate([row,{...row,n:'7',audio:'7',clips:'12',review:'2',recording:'合成'},
 {...row,n:1,lang:'en',family:'test',revision:'r2',audio:0,clips:0,review:0,recording:null},
 {suite:'tauvoice',family:'airline',lang:'zh',n:50,audio:0,clips:0}])
assert.equal(groups.size,2)
const v=groups.get('vcb')
assert.deepEqual([v.total,v.audio,v.clips,v.review],[13,12,21,3])
assert.deepEqual([...v.recordings],[['真人',5],['合成',7]])
assert.deepEqual([...v.revisions],['r1','r2'])
assert.equal(v.languages.get('zh'),12)
assert.equal(v.groups.get(row.family),12)
assert.equal(groups.get('tauvoice').audio,0)
assert.equal(languageName('zh'),'中文')
assert.equal(familyName('real_scenario/accent_cmp'),'口音 · 对照')
assert.equal(familyName('unknown-key'),'unknown-key')
assert.equal(aggregate([]).size,0)
console.log('通过公开来源目录、分组与语种、同组多录制来源、题数和音频段数分离。')
