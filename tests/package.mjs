import {execFileSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import assert from 'node:assert/strict'

// 只读取一次运行包目录。按与 Maven 相同的资源类型核对，新增模块无需再手填清单。
const listing=execFileSync('jar',['tf','backend/target/voice-eval.jar'],{encoding:'utf8'})
const entries=new Set(listing.split(/\r?\n/))
const files=readdirSync('frontend',{recursive:true}).filter(file=>/\.(js|css|html|svg)$/.test(file))
for(const file of files){
 const relative=file.replaceAll('\\','/')
 assert.ok(entries.has('BOOT-INF/classes/static/'+relative),'运行包缺少前端资源 '+relative)
}
assert.ok(entries.has('BOOT-INF/classes/presets/sample.json'),'运行包缺少固定样本清单')
for(const file of entries){
 assert.doesNotMatch(file,/legacy\/|\.py$|\.sqlite|\.wav$|\.env$/,'运行包不应包含历史或本地文件 '+file)
}
console.log('通过固定样本、运行包边界与全部 '+files.length+' 个前端资源检查。')
