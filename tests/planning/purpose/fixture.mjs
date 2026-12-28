// 合成同题投递。只提供输入、历史小结和按顺序展开的安排，候选没有结果和完成数。
export function example(size=4){
 const samples=Array.from({length:size},(_,i)=>'case-'+i)
 const fingerprints=samples.map(x=>'fp-'+x)
 const columns=['A','B'].map((slot,i)=>({slot,target:'v'+i,unit:i?.4:.1,inputs:samples.map(x=>'audio-'+x)}))
 const steps=samples.flatMap((sample,i)=>(i%2?[columns[1],columns[0]]:columns).map(({slot,target})=>
   ({slot,target,sample,round:1,reuse:false,source:''})))
 const facts={samples,fingerprints,steps,columns,total:steps.length,estimate:size*.5,targets:columns.map(c=>c.target),
  basis:'',basisSlot:'',basisRuns:[],origins:[],mode:'DIRECT',repeats:1,rules:'turn-1',routeHash:'local',
  benchmark:{available:true,matched:size,missing:[],extra:[],seen:[]},holdout:null}
 const rows=samples.map((sample,i)=>{
  const take=j=>({slot:columns[j].slot,target:'old'+j,run:'run'+i+j,input:columns[j].inputs[i],source:'earlier',
    status:'DONE',verdict:i===j?'EARLY':'TIMELY',audio:true,reused:false,invalidAnswer:false})
  return {sample,fingerprint:fingerprints[i],round:1,a:take(0),b:take(1),group:'WAIT',behavior:i===1?'改善':'不可判',reason:'需核对'}
 })
 const reference={rows,id:'earlier',candidate:'B',paired:true,basis:'',mode:'DIRECT',rules:'turn-1',routeHash:'local',
  firstPass:true,status:'COMPLETED',targets:['old0','old1'],repeats:1}
 return {facts,reference}
}
