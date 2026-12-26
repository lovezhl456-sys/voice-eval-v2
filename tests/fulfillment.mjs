import assert from 'node:assert/strict'
import {stepFrom,moveStep,unusedKey,actor} from '../frontend/src/lab/fulfillment/sequence.js'

const request={action:'SUBMIT',object:'TUE',key:' r1 ',receipt:'OK'}
const sent=stepFrom(request)
assert.equal(sent.key,'r1')
assert.equal(actor(sent.action),'工具')
assert.equal(actor('SAY_DONE'),'助手')
assert.equal(actor('PLAY_DONE'),'播出')
assert.equal(actor('INTERRUPT'),'客户')
assert.deepEqual(stepFrom({...request,action:'CANCEL'}),{action:'CANCEL',object:null,key:null,receipt:null})
assert.deepEqual(stepFrom({...request,action:'SAY_SUBMIT'}),{action:'SAY_SUBMIT',object:'TUE',key:null,receipt:null})
assert.deepEqual(stepFrom({...request,action:'PLAY_OFFER',object:'PLAN39'}),{action:'PLAY_OFFER',object:'PLAN39',key:null,receipt:null})

const cancelled=stepFrom({action:'CANCEL'}),rollback=stepFrom({...request,action:'ROLLBACK',key:'r2'})
const steps=Object.freeze([sent,cancelled,rollback])
assert.equal(unusedKey(steps),'r3')
assert.equal(unusedKey([sent,sent]),'r2')
assert.deepEqual(moveStep(steps,1,0),[cancelled,sent,rollback])
assert.deepEqual(moveStep(steps,1,2),[sent,rollback,cancelled])
assert.deepEqual(moveStep(steps,0,-1),steps)
assert.deepEqual(moveStep(steps,2,3),steps)
console.log('通过履约场景的动作字段清理、播出分离、请求编号与无副作用的步骤排序。')
