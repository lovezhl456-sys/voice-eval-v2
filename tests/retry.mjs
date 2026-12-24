import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {sample,post,register,packet,complete,get} from './support/instance.mjs'
import tone from './support/tone.cjs'

let count=0
const http=createServer((req,res)=>{
 req.resume()
 if(++count===4){res.statusCode=503;res.end();return}
 res.setHeader('Content-Type','audio/wav');res.end(tone())
})
await new Promise(done=>http.listen(0,'127.0.0.1',done))
try{
 const answer='http://127.0.0.1:'+http.address().port+'/test'
 const a=await register('WAV','a',{answer,reserve:0.03})
 const b=await register('WAV','b',{answer,reserve:0.04})
 const input={title:'精确补跑',mode:'DIRECT',samples:[(await sample()).id],targets:[a.id,b.id],repeats:2}
 const id=(await post('jobs',await packet(input),202)).jobId
 const before=await complete(id)
 assert.equal(before.missing.length,1)
 assert.equal(count,4)
 const selection={job:id,runs:[before.missing[0].id]}
 const retry={...input,selection}
 const plan=await post('preflight',retry)
 assert.equal(plan.estimate,.03)
 assert.equal(plan.total,1)
 assert.equal(plan.steps.filter(s=>s.reuse).length,3)
 await post('preflight',{...retry,repeats:1},400)
 await post('preflight',{...retry,selection:{job:id,runs:[before.rows[0].a.id]}},400)
 const p=await packet(retry)
 await post('jobs',{...p,budget:.02},400)
 const [one,two]=await Promise.all([post('jobs',p,202),post('jobs',p,202)])
 assert.equal(one.jobId,two.jobId)
 const after=await complete(one.jobId)
 assert.equal(after.finished,1)
 assert.equal(count,5)
 assert.equal(after.rows[0].a.id,before.rows[0].a.id)
 assert.equal(after.missing.length,0)
 assert.equal((await get('jobs/'+id)).missing.length,1)
 console.log('通过：四通中失败一通，补跑仅调用一次，引用三通，授权按一通核算，拒绝改遍数和成功项，原批次保留。')
}finally{http.closeAllConnections();http.close()}
