import assert from 'node:assert/strict'
import {get,post,headers,url,seed,sample} from './support/instance.mjs'
import tone from './support/tone.cjs'
// 训练权限按音频内容生效，每次重复测试使用单独的夹具。
const recording=await sample(tone(.14+Number.parseInt(seed,16)/4294967296*.02))
const task={name:'独立标注'+seed,samples:[recording.id],lang:'zh',split:'train',rights:'自有测试材料',allowed:true,assignee:'听评人'}
await post('labels',{...task,split:'evaluation'},400)
const id=(await post('labels',task)).ids[0]
async function checkInbox(){
 const list=await get('labels')
 const count=await get('labels/inbox')
 assert.deepEqual(count,{total:list.length,pending:list.filter(v=>v.reviewed<v.total).length})
}
await checkInbox()
const entry='labels/'+id
const edit={version:1,index:0,item:{startMs:0,endMs:160,text:'测试',intent:'turn',tail:'complete',notes:'确认',status:'approved',words:[{word:'测',start:0,end:70},{word:'试',start:70,end:160}]}}
await post(entry,{...edit,item:{...edit.item,endMs:90}},400)
await post(entry,{...edit,item:{...edit.item,text:'不一致'}},400)
await post(entry,edit)
await post(entry,edit,409)
await checkInbox()
assert.equal((await get(entry+'?version=1')).data.items.length,0)
assert.equal((await get(entry)).data.items[0].words.length,2)
const pack=await fetch(url+'api/'+entry+'/export?version=2',{method:'POST',headers})
assert.equal(pack.status,200)
const bytes=Buffer.from(await pack.arrayBuffer())
assert.equal(bytes.subarray(0,2).toString(),'PK')
assert.ok(bytes.includes(Buffer.from('manifest.ndjson')))
const no=(await post('labels',{...task,name:'仅评测'+seed,allowed:false,split:'evaluation'})).ids[0]
await post('labels/'+no+'/export?version=1',{},400)
await post('labels',task,400)
const capture=Buffer.alloc(24+3*216)
capture.writeUInt32LE(0xa1b2c3d4)
capture.writeUInt32LE(101,20)
for(let i=0;i<3;i++){
 const a=24+i*216
 capture.writeUInt32LE(i*20000,a+4);capture.writeUInt32LE(200,a+8);capture.writeUInt32LE(200,a+12)
 const ip=a+16;capture[ip]=0x45;capture[ip+9]=17;capture.writeUInt16BE(180,ip+24)
 const rtp=ip+28;capture[rtp]=128;capture[rtp+1]=8;capture.writeUInt16BE(i,rtp+2)
 capture.writeUInt32BE(i*160,rtp+4);capture.fill(213,rtp+12,rtp+172)
}
const data=new FormData()
for(const [k,v] of Object.entries({title:'离线验证',stream:0,lossPct:0,jitterMs:0,bufferMs:40,seed:7}))data.set(k,v)
data.set('file',new Blob([capture]),'example.pcap')
await post('replay',data,400)
data.set('authorized','true')
const saved=await post('replay',data)
const report=await get('replay/'+saved.id)
assert.equal(report.streams[0].codec,'PCMA')
assert.equal(report.packets.length,3)
assert.equal(report.reference,report.received)
assert.equal(report.lost,0)
console.log('通过：标注权限、版本、冲突、时间校验与训练包，PCAP 许可、离线复演与音轨一致性。')
