import assert from 'node:assert/strict'
import {continuation,waitSummary,recheckSignal,bargeReview,reviewEnd,grounded} from '../frontend/src/analysis/continuation.js'

const event=(ms,type,text='')=>({ms,type,text})
const input=(at,first=at,joint=320)=>({verdict:'EARLY',durationMs:8000,events:[
 event(1000,'label.criterion'),event(2500,'label.continuation','续说核对至 4200 ms，双方同时有声 '+joint+' ms'),
 event(first,'output.first'),event(at,'label.early'),event(1450,'realtime.gate.hold'),event(2700,'realtime.gate.continued')]})
const pause=input(2000)
assert.equal(continuation(pause).stage,'pause')
assert.equal(continuation(pause).joint,320)
assert.equal(continuation(input(2500)).stage,'speech')
assert.equal(continuation(input(2800,2780)).first,2780)
assert.equal(continuation(input(2800,2780)).focus,2800)
assert.equal(continuation(input(4200)).stage,'')
assert.equal(continuation(input(780)).stage,'')
assert.equal(continuation(input(1800,1800,2000)),null)
assert.equal(continuation({...pause,durationMs:null}),null)
assert.equal(continuation({...pause,durationMs:4050}),null)
assert.equal(continuation({events:[]}),null)
assert.equal(continuation({events:[event(1460,'realtime.gate.hold')]}),null)
const clean={...input(4600,4560,0),verdict:'TIMELY'}
assert.equal(continuation(clean).stage,'')
assert.equal(waitSummary(clean),'已等到续说 · 同时有声 0 ms')
const edge=event(4200,'label.uncertain','已通过等待检查，句末之后还有客户声音，请核对选区或指定续说终点')
const tail=(...events)=>({verdict:'REVIEW',durationMs:8000,events:[...clean.events.slice(0,2),...events]})
assert.equal(reviewEnd(tail(edge)),4200)
assert.equal(reviewEnd({...tail(edge),verdict:'TIMELY'}),null)
assert.equal(reviewEnd(tail(edge,edge)),null)
assert.equal(reviewEnd(tail({...edge,ms:4199})),null)
assert.equal(reviewEnd(tail({...edge,text:'仅有短声'})),null)
assert.equal(reviewEnd(tail()),null)
assert.equal(reviewEnd(null),null)
assert.equal(recheckSignal(clean),'unreported')
const checked={...clean,events:[...clean.events,event(4400,'realtime.gate.reheard')]}
assert.equal(recheckSignal(checked),'reported')
assert.equal(recheckSignal({...checked,events:checked.events.filter(e=>e.type!=='realtime.gate.continued')}),'')
const marker=event(4400,'realtime.gate.grounded')
const confirmed={...clean,events:[...clean.events,marker]}
assert.ok(grounded(confirmed))
assert.equal(recheckSignal(confirmed),'reported')
assert.equal(continuation(confirmed).reheard,false)
assert.equal(grounded(checked),false)
const direct={events:[marker]}
assert.ok(grounded(direct))
assert.equal(continuation(direct),null)
assert.equal(recheckSignal(direct),'')
assert.equal(grounded({events:[event(-1,'realtime.gate.grounded')]}),false)
assert.equal(grounded({events:[event(20,'realtime.gate.context')]}),false)
assert.equal(grounded(null),false)
clean.events[1].text='缺少完整边界'
assert.equal(waitSummary(clean),'')
assert.equal(recheckSignal(clean),'')
const interruption={verdict:'EARLY',durationMs:7800,turns:[{}, {turn:2,voiceMs:3120,endMs:5000,waitMs:-1880}],
 events:[event(2160,'play.start'),event(2980,'input.next'),event(3120,'output.next'),event(3280,'play.clear'),event(6100,'play.start')]}
assert.deepEqual(bargeReview('BARGE',interruption),{focus:3120,stop:3280,end:5000,next:6100})
assert.equal(bargeReview('BACKCHANNEL',interruption),null)
assert.equal(bargeReview('BARGE',{...interruption,verdict:'PASS'}),null)
assert.equal(bargeReview('BARGE',{...interruption,events:interruption.events.slice(1)}),null)
assert.equal(bargeReview('BARGE',{...interruption,events:[...interruption.events,event(5000,'play.start')]}),null)
interruption.events[4].ms=4400
assert.equal(bargeReview('BARGE',interruption),null)
console.log('通过等待和续说定位、打断题旧回答尾音提示、首声区分、缺证据回退')
