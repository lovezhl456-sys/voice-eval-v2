import assert from 'node:assert/strict'
import {clockValue,durations,exportRows,findings,telephoneEvidence} from '../frontend/src/analysis/telephony/evidence.js'

const caller={
 side:'caller',codec:'PCMU',signal:{inviteMs:5,connectedMs:145,byeMs:540,byeAckMs:560},
 media:{firstPacketMs:0,firstDecodedMs:0,firstVoiceMs:200,lastPacketMs:200,byeMs:220},
 packets:{received:11,sent:0,decoded:11,gaps:0,afterBye:0},flags:[]
}
const callee={
 side:'callee',codec:'PCMA',signal:{inviteMs:2,connectedMs:2,byeMs:100,byeAckMs:null},
 media:{firstPacketMs:20,firstDecodedMs:40,firstVoiceMs:null,lastPacketMs:180,byeMs:210},
 packets:{received:9,sent:0,decoded:8,gaps:3,recovered:1,afterBye:null},
 flags:['SILENT','NO_BYE_ACK','GAPS','POST_BYE_UNKNOWN']
}

const intervals=leg=>durations(leg).map(([,ms])=>ms)
assert.deepEqual(intervals(caller),[140,0,200,20])
assert.deepEqual(intervals(callee),[0,20,null,null])
assert.equal(durations(callee)[0][2],'同毫秒')
assert.equal(durations(caller)[1][2],'同一帧')
assert.deepEqual(intervals({signal:{inviteMs:90,connectedMs:15}}),[null,null,null,null])
assert.equal(clockValue(null),'—')
assert.equal(clockValue(0),'0 ms')
assert.equal(findings(callee).audible,false)
assert.equal(findings(caller).audible,true)
assert.equal(findings({...caller,flags:['AFTER_BYE']}).tone,'red')
assert.match(findings(callee).notes.join(' '),/回|缺口/)
assert.match(findings(callee).notes.join(' '),/未观测挂断后媒体/)
assert.doesNotMatch(findings(callee).notes.join(' '),/丢包/)

const old=telephoneEvidence({result:{events:[{type:'sip.invite',ms:0},{type:'sip.ack',ms:0}]}})
assert.deepEqual(old,{legs:[],legacy:2,relevant:true})
assert.equal(telephoneEvidence({result:{trace:{observer:'direct'}}}).relevant,false)
assert.deepEqual(telephoneEvidence({result:{trace:{phone:[caller,callee]}}}).legs,[caller,callee])

const csv=exportRows([{...caller,address:'private-name',id:'private-name',flags:['private-name']},callee])
assert.equal(csv.length,3)
assert.ok(csv.every(row=>row.length===csv[0].length))
assert.doesNotMatch(JSON.stringify(csv),/private-name/)
assert.equal(csv[1][csv[0].indexOf('挂断后收到 包')],0)
assert.equal(csv[2][csv[0].indexOf('挂断后收到 包')],'')
console.log('通过电话双时钟、同帧与缺证、挂断后观测、旧记录和脱敏导出。')
