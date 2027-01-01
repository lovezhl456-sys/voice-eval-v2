import {readdirSync,readFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {resolve,dirname,join} from 'node:path'
import {createHash} from 'node:crypto'

const root=resolve('backend/src/main/java/cn/voicelab')
const graph=new Map()
const layers={'VoiceApplication.java':6,common:0,audio:1,library:2,labeling:3,control:2,systems:3,phone:4,evaluation:5,answers:5,lab:5,replay:5.5,jobs:6,migration:3,reports:7,regression:8,web:9}
const files=readdirSync(root,{recursive:true}).filter(x=>x.endsWith('.java'))
for(const file of files){
 const mod=file.split('/')[0]
 const code=readFileSync(join(root,file),'utf8')
 if(/^(evaluation\/fixed\/|phone\/Fixed|jobs\/probe\/|regression\/probe\/)/.test(file))
  assert.doesNotMatch(code,/ProbeStudio|ModelRoles|RealtimeReplies|SpeechClient|\.draftSuggestion\(/,file+' 不能调用起草或合成模型')
 if(file.startsWith('evaluation/fixed/'))
  assert.doesNotMatch(code,/JdbcTemplate|DataSource|org\.springframework|\.playback\(/,'媒体循环只消费冻结帧表')
 if(file.startsWith('regression/probe/'))
  assert.doesNotMatch(code,/cn\.voicelab\.phone|\.FixedPlayback|ProbeWorker/,'日历模块只可登记时点')
 assert.ok(!/sqlite|Runtime\.getRuntime\(\)\.exec|mjsip-media-gateway/.test(code),file+' 违反独立后端边界')
 if(file.startsWith('jobs/probe/media/'))
  assert.doesNotMatch(code,/JdbcTemplate|DataSource|org\.springframework|javax\.sql|ServerSocket|java\.net\./)
 if(file==='jobs/probe/media/MediaSession.java'){
  assert.equal(code.match(/new ProcessBuilder\(/g)?.length,1)
  assert.ok(code.includes('Path.of(System.getProperty("java.home"),"bin","java")'))
  assert.ok(code.includes('Path.of(System.getProperty("java.class.path")).toRealPath()'))
  assert.ok(code.includes('"-jar",jar.toString(),"--fixed-media-child"'))
  assert.ok(code.includes('builder.environment().clear()'))
  assert.doesNotMatch(code,/\.command\(|getenv\(|\.redirectInput\(/)
 }else assert.doesNotMatch(code,/ProcessBuilder/,file+' 禁止创建其他进程')
 for(const [,dep] of code.matchAll(/cn\.voicelab\.(\w+)\./g)){
  if(dep===mod)continue
  assert.ok(layers[dep]<=layers[mod],file+' 反向依赖 '+dep)
  if(!graph.has(mod))graph.set(mod,new Set())
  graph.get(mod).add(dep)
 }
}
const visiting=new Set(),seen=new Set()
function visit(node){
 assert.ok(!visiting.has(node),'循环依赖 '+node)
 if(seen.has(node))return
 visiting.add(node)
 for(const child of graph.get(node)||[])visit(child)
 visiting.delete(node);seen.add(node)
}
for(const mod of graph.keys())visit(mod)
const ui=resolve('frontend/src')
const modules=readdirSync(ui,{recursive:true}).filter(name=>name.endsWith('.js'))
for(const name of modules){
 const path=join(ui,name),text=readFileSync(path,'utf8')
 assert.doesNotMatch(text,/返回总导航|localhost:8080|127\.0\.0\.1:8080/)
 for(const [,target] of text.matchAll(/(?:from |new URL\(|\bimport\()['"]([.][.\/][^'"]+?\.js)['"]/g)){
  const linked=resolve(dirname(path),target)
  assert.ok(linked.startsWith(ui+'/')&&existsSync(linked),name+' 缺少依赖 '+target)
  if(!graph.has(path))graph.set(path,new Set())
  graph.get(path).add(linked)
 }
}
visit(join(ui,'main.js'))
const meter=readFileSync(join(root,'audio/PlayoutMeter.java'),'utf8')
assert.doesNotMatch(meter,/cn\.voicelab\.(?!audio)|System\.|java\.(io|net|sql)|logger|org\.springframework/,'样点计量只接受本地数值')
const projection=readFileSync(join(ui,'analysis/playout/evidence.js'),'utf8')
assert.doesNotMatch(projection,/\b(document|window|fetch|sessionStorage|localStorage|api)\b/,'采集统计须可独立验证')
const reviewPage=readFileSync('frontend/label-review.html','utf8')
assert.ok(reviewPage.includes('./src/quality/desk.js')&&!reviewPage.includes('./src/main.js'))
const blind=join(ui,'quality/desk.js')
visit(blind)
assert.deepEqual([...graph.get(blind)], [join(ui,'quality/choice.js')])
assert.ok(!graph.has(join(ui,'quality/choice.js')),'独立盲审不能读取工作台其他模块')
assert.doesNotMatch(readFileSync(blind,'utf8'),/bootstrap|api\/audio|prelabel|vl_annotation/)
for(const f of modules)assert.ok(seen.has(join(ui,f)),'前端入口未引用 '+f)
// 报告入口组装内容、时间轴和判定模块。复用计算不能反向加载报告路由或弹窗。
for(const folder of ['analysis/insights','analysis/inspection','analysis/trace','analysis/playout','analysis/endpoint','analysis/decision','trends/issues']){
 const prefix=join(ui,folder)+'/'
 for(const [from,deps] of graph){
  if(!from.startsWith(prefix))continue
  for(const dep of deps)assert.ok(!dep.startsWith(join(ui,'analysis/report')+'/'),folder+' 反向依赖报告页面')
 }
}
// 目的计算不可读取页面或发请求。跨页面只共享纯判定与表单字段。
for(const file of ['evaluate','matching','check','readiness','selections']){
 const path=join(ui,'planning/purpose',file+'.js')
 const source=readFileSync(path,'utf8')
 assert.doesNotMatch(source,/\b(document|window|fetch|sessionStorage|localStorage)\b/,file+' 依赖浏览器状态')
 for(const dep of graph.get(path)||[])assert.ok(!['plan.js','ui.js','planning/preflight.js'].includes(dep.slice(ui.length+1)),file+' 依赖页面或授权入口')
}
// 双侧统计与来源判断不依赖页面状态。复听页只允许读取证据、保存复核与核准原题。
const paired=join(ui,'analysis/inspection/pairs')
for(const name of readdirSync(paired).filter(f=>f.endsWith('.js'))){
 const source=readFileSync(join(paired,name),'utf8')
 assert.doesNotMatch(source,/\b(localStorage|sessionStorage|indexedDB|fetch)\b/,name+' 复听不保留私人原文或引入独立请求')
 if(['eligibility.js','coverage.js'].includes(name))
  assert.doesNotMatch(source,/\b(document|window|location|history|api)\b/,name+' 统计依赖页面状态')
 for(const [,action]of source.matchAll(/\bapi\(['"]([^'"]+)['"]/g))
  assert.ok(['inspections/pairs','inspections/read','inspections/','labels/semantic/linked','labels/semantic/confirm'].includes(action),name+' 超出复核范围')
}
// 与处理器之间只走私有套接字，回答复核仅能使用固定回环网关的本地工作流。
const start=readFileSync('deploy/start.sh','utf8')
assert.ok(start.includes('"$VOICE_LABEL_SOCKET" "$VOICE_LABEL_CONFIG" "$$"'),'预标进程须跟随 Java 启动器的 PID')
for(const file of ['server','predict','alignment','recognition','spoken']){
 const code=readFileSync('label-worker/'+file+'.py','utf8')
 assert.doesNotMatch(code,/https?:\/\/|sqlite|mysql|voice-eval-workbench|\.AF_INET|\brequests\.|shell=True|\/Users\//)
 if(file!=='server')assert.doesNotMatch(code,/subprocess|\bsocket\.|\bos\.system/)
}
assert.ok(start.includes('"$VOICE_ANSWER_SOCKET" "$VOICE_ANSWER_CONFIG" "$$"'),'回答复核须跟随本机启动器')
for(const file of ['server','engine','verdict','semantic','label_draft']){
 const code=readFileSync('answer-worker/'+file+'.py','utf8')
 assert.doesNotMatch(code,/https?:\/\/|sqlite|mysql|voice-eval-workbench|\.AF_INET|\brequests\.|shell=True|\/Users\//)
 assert.doesNotMatch(code,/subprocess|\bos\.system|urlopen|Authorization/)
 if(file==='engine'){
  for(const key of ['http.client.HTTPConnection("127.0.0.1", 8790','eval.judge.gpt','openai','row.get("external") is not True','gpt-6.3-astra','X-Gateway-Expected-Model','X-Gateway-Expected-Provider','X-Gateway-Expected-Revision'])
   assert.ok(code.includes(key),'缺少本机运行约束 '+key)
  assert.equal(code.match(/HTTPConnection\(/g)?.length,1)
 }else assert.doesNotMatch(code,/http\.client/)
}
const list=JSON.parse(readFileSync('benchmarks/five-way/sample.json','utf8')).cases
assert.equal(createHash('sha256').update(list.map(x=>x.id).join('\n')).digest('hex'),'30367d3ac39e9974ef9d0c479f571574de839d570c4115f66d8c546d79093dc8')
console.log('通过：Java 依赖方向、前端入口与模块、本机标注与回答核对边界、原始 120 题顺序。')
