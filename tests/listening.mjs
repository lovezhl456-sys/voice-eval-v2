import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync('frontend/src/analysis/listening/data.js','utf8')
const {pairRows,delay,anchor,windowMs}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const jobs=['base','new'].map(id=>({
 id,mode:'DIRECT',plan:{rules:'v1',routeHash:'1'},
 rows:[1,2].map(round=>({round,sample:'x',fingerprint:'fp',title:'题'+round,
    a:{id:'a'+id+round,mixed:'x',assistant:'a',caller:'c',result:{durationMs:6000,events:[{type:'output.first',ms:1200}]}},
    b:{id:'b'+id+round,mixed:'y',result:{durationMs:6000,events:[]}}})),
 listening:{items:{['a'+id+'1']:{run:'a'+id+'1',caller:'c',assistant:'a',pointMs:4000,endMs:1200,voiceMs:800,usefulMs:4400}}}
}))
const [base,newer]=jobs
const pairs=pairRows(newer,null,'AB')
assert.equal(pairs.length,2)
assert.equal(anchor(pairs[0].tracks[0]),4000)
assert.equal(anchor(pairs[1].tracks[0]),1200)
assert.equal(delay(pairs[0].tracks[0].hint,'voiceMs'),-400)
assert.equal(delay(pairs[0].tracks[0].hint,'usefulMs'),3200)
assert.equal(delay(pairs[1].tracks[0].hint,'usefulMs'),null)
assert.deepEqual(windowMs(1610,6000),[0,3610])
assert.deepEqual(windowMs(5020,6000),[3020,6000])
assert.equal(windowMs(null,6000),null)
assert.ok(pairs.every(r=>r.pairable))
assert.equal(pairRows(newer,{...base,mode:'SIP'},'A').length,0)
base.rows.reverse()
assert.deepEqual(pairRows(newer,base,'A')[0].tracks.map(x=>x.run.id),['abase1','anew1'])
base.rows[0].fingerprint='other'
assert.equal(pairRows(newer,base,'B')[1].pairable,false)
base.rows[1].b.id='bnew1'
assert.equal(pairRows(newer,base,'B')[0].pairable,false)
base.rows[1].a.assistant='changed'
assert.equal(pairRows(newer,base,'A')[0].tracks[0].hint,null)
console.log('通过同题乱序、不同线路、不同指纹、沿用结果、缺少录音坐标和两秒听窗检查。')
