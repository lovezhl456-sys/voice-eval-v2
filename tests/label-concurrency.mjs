import assert from 'node:assert/strict'
import {headers,url,get,post,seed} from './support/instance.mjs'
import {trackForm,timingPoint} from './support/label-fixture.mjs'

// 从不同页面使用同一版本保存。应当只有一方追加版本，另一方收到可理解的冲突，不能静默覆盖。
const write=async(path,body)=>{
 const response=await fetch(url+'api/'+path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)})
 const {message,version}=await response.json()
 return {status:response.status,message,version}
}
const id=(await post('labels/tracks',trackForm('并发修订 '+seed))).ids[0]
const path='labels/'+id
for(let version=1;version<=6;version++){
 const commands=Array.from({length:4},(_,i)=>({index:0,version,item:{...timingPoint,notes:version+'-'+i},
  action:'WAIT',untilMs:1300,reviewBy:'assisted'}))
 const results=await Promise.all(commands.map(body=>write(path,body)))
 assert.deepEqual(results.map(x=>x.status).sort(),[200,409,409,409])
 const winner=results.findIndex(r=>r.status===200)
 assert.equal(results[winner].version,version+1)
 assert.ok(results.filter(r=>r.status===409).every(r=>r.message?.includes('版本')))
 const {data,versions}=await get(path)
 assert.equal(data.version,version+1)
 assert.equal(data.items.length,1)
 assert.equal(versions.length,version+1)
 assert.equal(data.items[0].notes,commands[winner].item.notes)
}
console.log('通过：同一标注连续六轮四方并发提交，每轮仅追加一个版本，另外三方均获得版本冲突。')
