import {post,seed} from '../support/instance.mjs'
import {trackForm,timingPoint} from '../support/label-fixture.mjs'
export const path='labels/semantic/'
export const item={...timingPoint,startMs:1300,endMs:1800,text:'查询乙的价格，只看周末',tail:'complete'}
export const draft={intent:'查询价格',subject:'乙',conditions:'只看周末',withdrawn:'',key:'给出周末价格',forbidden:'不要报工作日价格',
 allowClarify:false,gap:'',quotes:{intent:'查询',subject:'乙',conditions:'只看周末',withdrawn:'',key:'价格',forbidden:'只看周末'}}
export async function seedRow(tag,train=false,action='REPLY'){
 const id=(await post('labels/tracks',trackForm('语义题名 '+seed+tag,{train}))).ids[0]
 await post('labels/'+id,{version:1,index:0,action,item})
 return {id,version:2}
}
export function confirm(source,task=null){
 return {pin:source.pin,revision:0,rubric:0,attempt:task?.attempt??null,draft,reviewer:'隔离测试',heard:true,confirmed:true,append:false}
}
