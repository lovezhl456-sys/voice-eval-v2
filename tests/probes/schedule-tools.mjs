import {write,order,seed} from './fixture.mjs'
export const iso=(ms)=>new Date(ms).toISOString().slice(0,10)
export function times(ms,override={}){
 return {zone:'UTC',startDate:iso(ms-86400000),endDate:iso(ms+3*86400000),days:[1,2,3,4,5,6,7],
  start:'00:00',end:'00:00',interval:1,unit:'MINUTES',times:[],...override}
}
export async function spec(t,v,extra={}){
 const now=Date.now()
 return {choice:(await order(t,v)).choice,name:'回环巡检 '+seed,rule:times(now),
  limits:{expiresMs:now+4*86400000,daily:10,total:12,budgetMicros:0},...extra}
}
export const createPlan=spec=>write('plans',{spec,baseRevision:0})
export const command=(p,path,extra={},status=200)=>write('plans/'+p.id+'/'+path,{revision:p.revision,confirmed:true,...extra},status)
