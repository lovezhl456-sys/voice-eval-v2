import {randomUUID} from 'node:crypto'
import {get,post,waitFor} from '../support/instance.mjs'

export function event(order,frame,kind,generation=1,samples=0,level=1500,phase='BEFORE'){
 return {order,frame,phase,kind,generation,turn:1,fragment:false,alias:false,
  signal:kind==='AUDIO'?[{samples,level,hz:0,offset:0}]:[]}
}
export const scene=(events,frames=3,protocol='STREAM')=>({version:1,generator:1,protocol,rules:'audio-9.2',stop:'WINDOW',
 frames,cueMs:0,seed:72365,events,faults:[]})
export const three=early=>scene([event(1,0,'START'),event(2,0,'AUDIO',1,480,1400),event(3,early?0:1,'AUDIO',1,480),
 event(4,2,'AUDIO',1,480,1600),event(5,2,'DONE')])
export const cancel=phase=>scene([event(1,0,'START'),event(2,0,'AUDIO',1,480,1400),event(3,0,'AUDIO',1,480),
 event(4,0,'CANCEL',1,0,0,phase)],1)
export function source(protocol,frames=32){
 const track=scene([event(1,3,'START'),event(2,3,'AUDIO',1,480),event(3,6,'AUDIO',1,1440,-1560),event(4,8,'DONE')],frames,protocol)
 if(protocol==='FISH')Object.assign(track.events[1],{fragment:true,alias:true})
 return track
}
export const add=(scene,title='合成实验',extra={})=>post('media/scenes',{requestId:randomUUID(),scene,title,revise:false,parent:null,...extra})
export const query=async(scenes,extra={})=>({requestId:randomUUID(),build:(await get('media/info')).build.digest,scenes,suite:null,
 mode:'VIRTUAL',prior:null,repeats:1,policy:'ALL',select:[],capacity:0,...extra})
export const launch=async(scenes,extra={})=>post('media/jobs',await query(scenes,extra))
export const finish=id=>waitFor('media/jobs/'+id,item=>!['QUEUED','RUNNING','STOPPING'].includes(item.job.state))
export const run=async (scenes,extra={})=>finish((await launch(scenes,extra)).id)
export const detail=id=>get('media/runs/'+id+'/detail')
export const access=id=>get('media/runs/'+id+'/access')
export const freeze=(cases,title='合成回归',extra={})=>post('media/suites',{requestId:randomUUID(),cases,title,parent:null,revise:false,...extra})
export const pair=(a,b)=>get('media/compare?left='+a+'&right='+b)
