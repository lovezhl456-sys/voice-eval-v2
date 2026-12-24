// 同一份受控回答依次通过、退步、持续失败、修复、复发。只访问测试服务器回环地址。
import {strict as assert} from 'node:assert'
import {createServer} from 'node:http'
import {sample,register,packet,complete,get,post,seed} from './support/instance.mjs'
import {save,start,finish,submit} from './support/regression.mjs'
import tone from './support/tone.cjs'

let sent=0,broken=false
const server=createServer((req,res)=>{
 req.resume()
 if(req.url==='/tts'){
  res.setHeader('Content-Type','audio/wav');res.end(tone());return
 }
 const asr=req.url==='/asr'
 if(asr)sent++
 if(broken){res.statusCode=503;res.end('fixture failed');return}
 res.setHeader('Content-Type','application/json')
 res.end(JSON.stringify({text:asr?'用户问题':req.url==='/ok'?seed:'错误回答'}))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try{
 const base='http://127.0.0.1:'+server.address().port
 const make=(v,ok)=>register('CASCADE',v,{model:'test',voice:'test',asr:base+'/asr',answer:base+(ok?'/ok':'/wrong'),tts:base+'/tts',reserve:.01})
 const sample1=await sample(),sample2=await sample(tone(.19))
 const pattern=[true,false,false,true,false,true,true]
 const targets=[]
 for(const [n,ok] of pattern.entries())targets.push(await make(n===6?'V10':'V'+(n+1),ok))
 const fixed=async (targets,extra={})=>{
  const input={title:'口径 '+seed,mode:'DIRECT',samples:[sample1.id],targets:targets.map(x=>x.id),repeats:1,...extra}
  const job=await complete((await post('jobs',await packet(input),202)).jobId)
  return targets.map((t,n)=>({job:job.id,slot:extra.basis?'B':'ABCDE'[n]}))
 }
 const lines=[...await fixed(targets.slice(0,4)),...await fixed(targets.slice(4))]
 const query={axis:'VERSION',lines,baseline:lines[0],commonOnly:false,suite:''}
 const analyze=(changes={},status)=>post('trends',{...query,...changes},status)
 const data=await analyze(),seg=data.segments[0]
 assert.equal(data.segments.length,1)
 assert.equal(seg.points.length,7)
 assert.equal(seg.commonTexts,1)
 assert.equal(seg.commonTurns,1)
 assert.deepEqual(seg.rows[0].cells.map(c=>c.hit),pattern)
 assert.deepEqual(seg.rows[0].cells.map(c=>c.state),['达标','首次退步','持续失败','已修复','修复后复发','已修复','保持达标'])
 assert.equal(seg.points[1].versus.regressed,1)
 assert.equal(seg.points[2].previous.regressed,0)
 assert.equal(seg.points[3].previous.fixed,1)
 assert.equal(seg.points[3].metrics.charged,0)
 assert.equal(seg.points[3].metrics.cost,null)
 assert.equal(seg.points[4].anomalies,1)
 assert.match(seg.points[6].point.system,/V10$/)
 assert.notEqual(seg.points[6].point.target,seg.points[1].point.target)
 assert.equal(sent,7)
 const {id}=await post('trends/series',{title:'八号系列 '+seed,request:query})
 assert.deepEqual(await get('trends/series/'+id),query)
 assert.ok((await get('trends/options')).series.some(x=>x.id===id))
 await analyze({lines:[lines[0],lines[0]]},400)
 await analyze({lines:[{job:'other',slot:'A'}]},400)
 await analyze({axis:'auto'},400)
 await analyze({baseline:{job:'other',slot:'B'}},400)
 assert.equal((await analyze({suite:'unknown'})).segments[0].planned,0)
 assert.equal(sent,7)
 console.log('趋势通过 七条记录、同一系统不同 ID、共同分母、首次退步和复发、相邻与固定参照、系列读回、非法选择。')
 const full=await fixed([targets[0]],{samples:[sample1.id,sample2.id]}),both=[lines[0],...full]
 const strict=await analyze({lines:both})
 assert.equal(strict.segments.length,2)
 assert.match(strict.segments[1].reason,/遍次/)
 assert.match(strict.segments[1].warning,/覆盖/)
 const cross=await analyze({lines:both,commonOnly:true})
 assert.equal(cross.segments.length,1)
 assert.equal(cross.segments[0].planned,1)
 assert.equal(cross.segments[0].points.length,2)
 const original=await get('jobs/'+full[0].job)
 const local=await fixed([targets[1]],{basis:full[0].job,basisSlot:'A',selection:{job:full[0].job,runs:[original.rows[0].a.id]}})
 const extra=await analyze({lines:[...full,...local],baseline:full[0]})
 assert.equal(extra.excluded.length,1)
 assert.equal(extra.excluded[0].point.parent,full[0].job)
 assert.equal(extra.segments[0].planned,2)
 const settings={name:seed,mode:'DIRECT',samples:[sample1.id],targets:[targets[1].id],baseline:lines[0],repeats:1}
 const plan=await save(settings)
 const round=await finish((await start(plan,{...submit(plan),authorized:true,budget:1})).id)
 assert.equal(round.report.regressed,1)
 assert.equal(round.report.affected,1)
 assert.equal(round.report.signal,'发现退步')
 const planned=await analyze({lines:[{job:round.run.tasks[0].id,slot:'B'}],baseline:null})
 assert.deepEqual(planned.segments[0].reference.line,lines[0])
 assert.equal(planned.segments[0].points[0].versus.regressed,1)
 assert.ok(planned.segments[0].points[0].metrics.alerts.includes('新增退步超限'))
 // 两版都答错时没有新增退步，但仍须显示未解决的异常。
 const persisted=await save({...settings,baseline:lines[1],targets:[targets[2].id]})
 const again=await finish((await start(persisted,submit(persisted,{authorized:true,budget:1}))).id)
 assert.equal(again.report.regressed,0)
 assert.equal(again.report.affected,1)
 assert.equal(again.report.pairs[0].report.rows[0].changes[1],'仍失败')
 broken=true
 const problem=(await fixed([targets[0]]))[0]
 const version=await analyze({lines:[lines[0],problem]})
 assert.equal(version.segments[0].points.length,1)
 assert.equal(version.segments[0].points[0].point.line.job,lines[0].job)
 assert.match(version.excluded[0].reason,/更晚的异常/)
 const byTime=await analyze({axis:'TIME',lines:[problem,lines[0]]})
 assert.equal(byTime.segments[0].commonTexts,0)
 assert.equal(byTime.segments[0].commonTurns,0)
 assert.equal(byTime.segments[0].points[1].metrics.failed,1)
 assert.equal(byTime.segments[0].points[1].metrics.p95,null)
 assert.equal(byTime.segments[0].points[1].previous.compared,0)
 assert.equal(byTime.segments[0].rows[0].cells[1].state,'执行失败')
 console.log('趋势通过 题集分段、探索性交集、局部不替代整批、自动回归基线、保留同版较晚失败、无分母不判修复。')
}finally{server.closeAllConnections();server.close()}
