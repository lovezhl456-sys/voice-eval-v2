import assert from 'node:assert/strict'
import {seed,post} from './instance.mjs'
import {timingPoint,trackForm} from './label-fixture.mjs'

export async function heldSample(speaker='',split='holdout'){
 const form=trackForm('仅首次使用 '+seed)
 form.set('split',split)
 form.set('quality','clear')
 form.set('scene','合成音轨')
 form.set('speaker',speaker)
 const id=(await post('labels/tracks',form)).ids[0]
 await post('labels/'+id,{index:0,version:1,item:timingPoint,action:'WAIT',untilMs:1300})
 const [choice]=await post('labels/batch-cases/preview',{purpose:'timing',entries:[{id,version:2}],requireReply:true})
 const [made]=await post('labels/batch-cases',[{id,data:{request:choice.request,signature:choice.preview.signature}}])
 assert.ok(made.sample)
 return made.sample
}
