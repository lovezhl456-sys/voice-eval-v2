// 显式按 ES 模块解析，避免普通脚本把浏览器的模块语法错误遗漏。
import {readdirSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {blank,template} from '../../frontend/src/replay/editor/templates.js'
import {effects} from '../../frontend/src/replay/labels.js'

const ui='frontend/src'
const names=readdirSync(ui,{recursive:true}).filter(f=>f.endsWith('.js'))
const sources=names.map(n=>[n,readFileSync(ui+'/'+n,'utf8')])
const script=`const vm=require('node:vm');for(const [path,source] of JSON.parse(require('node:fs').readFileSync(0,'utf8')))new vm.SourceTextModule(source,{identifier:path})`
const checked=spawnSync(process.execPath,['--experimental-vm-modules','--no-warnings','-e',script],{input:JSON.stringify(sources),encoding:'utf8'})
assert.equal(checked.status,0,checked.stderr)
const source=readFileSync('backend/src/main/java/cn/voicelab/replay/model/Scene.java','utf8')
const kinds=source.match(/enum Effect \{([^}]+)\}/)[1].trim().split(/,\s*/)
assert.deepEqual(Object.keys(effects).sort(),kinds.sort())
assert.deepEqual(blank().events,[])
assert.deepEqual(template('three').events.filter(e=>e.kind==='AUDIO').map(e=>e.frame),[0,1,2])
assert.equal(template('cancel').events.at(-1).kind,'CANCEL')
assert.equal(template('limit').events.reduce((n,e)=>n+(e.signal[0]?.samples||0),0),484800)
console.log('通过浏览器模块语法 '+names.length+' 项、异常类型和可编辑样例输入')
