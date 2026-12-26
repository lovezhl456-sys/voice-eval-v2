import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {post,seed,register,packet,sample,waitFor,complete} from './support/instance.mjs'

// 本地忙碌端只响应健康检查。若有连接试图进入语音握手，即使没收到音频也算失败。
let probes=0,connections=0
const guards={}
const server=createServer((request,response)=>{
 if(request.url!=='/health'){connections++;response.writeHead(400);response.end();return}
 probes++
 response.setHeader('Content-Type','application/json')
 response.end(JSON.stringify({ok:true,service:'fish-realtime-mac',sessions:0,engine:{generations:1},evaluation_policies:['native','gated_resume','gated_focus'],...guards}))
})
// 不接管 HTTP 升级。JDK 的第一个健康检查会携带 h2c，仍按普通 GET 应答。
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try{
 const voice=await sample()
 // 旧端即使宣称支持策略名称，缺少推理版本仍需阻断。此时不能建立语音会话。
 const old=await register('FISH','旧网关 '+seed,{model:'gated_resume',answer:'http://127.0.0.1:'+server.address().port})
 const refused=await post('preflight',{mode:'DIRECT',samples:[voice.id],targets:[old.id],repeats:1,title:'核对续说版本 '+seed},400)
 assert.match(refused.message,/续说保护与让话版本/)
 Object.assign(guards,{resume_guard:'resume_v2',atd_yield:'atd_yield_v1'})
 const focus=await register('FISH','整句复核 '+seed,{model:'gated_focus',answer:'http://127.0.0.1:'+server.address().port})
 const focusInput={mode:'DIRECT',samples:[voice.id],targets:[focus.id],repeats:1,title:'核对整句复核版本 '+seed}
 assert.match((await post('preflight',focusInput,400)).message,/整句复核/)
 guards.focus_guard='focus_v1'
 assert.equal((await post('preflight',focusInput)).total,1)
 assert.equal(connections,0)
 const target=await register('FISH','忙碌端 '+seed,{model:'native',answer:'http://127.0.0.1:'+server.address().port})
 const data=await packet({mode:'DIRECT',samples:[voice.id],targets:[target.id],repeats:2,title:'等待空闲 '+seed})
 const id=(await post('jobs',data,202)).jobId
 const path='jobs/'+id
 const waiting=await waitFor(path,v=>v.status==='RUNNING'&&v.notice.includes('尚未送音'))
 assert.equal(waiting.finished,0)
 await post(path+'/pause',{})
 const paused=await waitFor(path,v=>v.status==='PAUSED')
 assert.equal(paused.finished,0)
 assert.ok(paused.rows.every(r=>r.a.status==='QUEUED'&&!r.a.result&&!r.a.caller))
 const pending=await post(path+'/remaining',{})
 assert.equal(pending.remaining,2)
 await post(path+'/resume',{revision:pending.revision,authorized:true})
 const again=await waitFor(path,v=>v.status==='RUNNING'&&v.notice.includes('尚未送音'))
 assert.equal(again.rows[0].a.id,waiting.rows[0].a.id)
 const ready=await waitFor(path,v=>v.finished||Number(v.notice.match(/(\d+) 秒 \//)?.[1])>=9,115)
 assert.equal(ready.finished,0)
 assert.equal(ready.status,'RUNNING')
 await post(path+'/cancel',{})
 const stopped=await complete(id)
 assert.equal(stopped.finished,0)
 assert.ok(stopped.rows.every(r=>!r.a.result&&!r.a.caller))
 assert.equal(connections,0);assert.ok(probes>3)
 console.log('通过：等待超过旧上限仍未送音。暂停后保留全部待执行通话，续跑复用原编号，取消未发起握手。')
}finally{server.closeAllConnections();server.close()}
