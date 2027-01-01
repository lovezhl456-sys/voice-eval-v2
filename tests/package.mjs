import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readdirSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

// 发布时同时核对项目版本和两个可见入口，运行时另由浏览器对照实际健康接口。
const version=readFileSync('backend/pom.xml','utf8').match(/<artifactId>voice-eval<\/artifactId>\s*<version>([^<]+)<\/version>/)?.[1]
assert.ok(version,'项目版本缺失')
const page=readFileSync('frontend/index.html','utf8')
assert.deepEqual([...page.matchAll(/>V([\d.]+)</g)].map(m=>m[1]),[version,version],'侧栏与构建版本不一致')

// 只读取一次运行包目录。按与 Maven 相同的资源类型核对，新增模块无需再手填清单。
const listing=execFileSync('jar',['tf','backend/target/voice-eval.jar'],{encoding:'utf8'})
const entries=new Set(listing.split(/\r?\n/))
const files=readdirSync('frontend',{recursive:true}).filter(file=>/\.(js|css|html|svg)$/.test(file))
for(const file of files){
 const relative=file.replaceAll('\\','/')
 assert.ok(entries.has('BOOT-INF/classes/static/'+relative),'运行包缺少前端资源 '+relative)
}
assert.ok(entries.has('BOOT-INF/classes/presets/sample.json'),'运行包缺少固定样本清单')
for(const item of ['db/migration/V25__probe_timing.sql','cn/voicelab/jobs/probe/ProbeTiming.class','db/migration/V24__probe_history.sql','db/migration/V23__fixed_probes.sql','cn/voicelab/phone/FixedDial.class',
 'cn/voicelab/jobs/probe/ProbeWorker.class','cn/voicelab/regression/probe/ProbeScheduler.class',
 'cn/voicelab/web/probe/ProbeSetupApi.class','cn/voicelab/web/probe/ProbePlanApi.class',
 'cn/voicelab/web/probe/ProbeStudioApi.class','cn/voicelab/web/probe/ProbeCallApi.class']){
 assert.ok(entries.has('BOOT-INF/classes/'+item),'缺少拨测入口 '+item)
}
const clocks=[...entries].filter(f=>f.endsWith('.dylib'))
for(const file of clocks){
 assert.match(file,/^BOOT-INF\/classes\/frame-clock\/voice-frame-(aarch64|x86_64)\.dylib$/)
 assert.ok(entries.has(file+'.sha256'))
 if(process.platform==='darwin'){
  const read=name=>execFileSync('/usr/bin/unzip',['-p','backend/target/voice-eval.jar',name])
  assert.equal(createHash('sha256').update(read(file)).digest('hex'),read(file+'.sha256').toString().trim(),'固定帧时钟摘要不符')
 }
}
for(const name of ['control/DarwinFrameTimer','evaluation/fixed/FrameCadence','jobs/probe/TrackStore','replay/store/ReplayWatch','reports/probe/CallScope','regression/probe/Quota'])
 assert.ok(entries.has('BOOT-INF/classes/cn/voicelab/'+name+'.class'),'缺少整改模块 '+name)
for(const file of entries){
 assert.doesNotMatch(file,/legacy\/|\.py$|\.sqlite|\.wav$|\.env$/,'运行包不应包含历史或本地文件 '+file)
}
console.log('通过固定样本、运行包边界与全部 '+files.length+' 个前端资源检查。')
