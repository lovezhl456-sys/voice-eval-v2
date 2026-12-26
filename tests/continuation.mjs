import assert from 'node:assert/strict'
import {continuation,waitSummary,recheckSignal} from '../frontend/src/analysis/continuation.js'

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
assert.equal(recheckSignal(clean),'unreported')
const checked={...clean,events:[...clean.events,event(4400,'realtime.gate.reheard')]}
assert.equal(recheckSignal(checked),'reported')
assert.equal(recheckSignal({...checked,events:checked.events.filter(e=>e.type!=='realtime.gate.continued')}),'')
clean.events[1].text='缺少完整边界'
assert.equal(waitSummary(clean),'')
assert.equal(recheckSignal(clean),'')
console.log('通过等待和续说定位、首声区分、缺证据回退')
