// 纯合成的多版本、多遍题集。只比较 A 和当前候选，id 不引用历史工作台。
function fixture(size=48,repeats=1){
 const order=Array.from({length:size},(_,i)=>'unit-'+(i+1))
 const samples=order.map((id,i)=>({id,title:'合成问句 '+(i+1),originalNo:i+1,
  spec:{durationMs:1000,clips:[]},mode:'SINGLE',labelScope:i<17?'WAIT_REPLY':'REPLY',fromLabel:true}))
 const letters=['A','B','C']
 const targets=letters.map(id=>({id,name:'系统 '+id,revision:'1',modes:['SINGLE'],kind:'ECHO',enabled:true,reserve:.25}))
 const sets=[{id:'full',samples:order,name:'固定题集'},{id:'subset',samples:order.slice(0,40),name:'冻结子集'}]
 const batches=['now','base'].map((id,i)=>({id,title:'演示 '+id,scopeKey:'same',mode:'DIRECT',routeHash:'route',rules:'frozen',
  status:'COMPLETED',targets:letters,questions:size,rounds:repeats,moment:'2025-02-0'+(2-i)}))
 const data={samples,targets,sets,batches,swap:false,removed:false,wrong:false,revision:1}
 data.job=(id,candidate='B')=>{
  const rows=[]
  for(let round=1;round<=repeats;round++)for(const s of samples){
   const n=rows.length+1
   const take=slot=>({
    id:[id,slot,round,s.id].join('-'),target:slot,status:'DONE',assistant:true,
    result:{verdict:n<=({A:1,B:2,C:4})[slot]?'EARLY':'TIMELY',events:[]}
   })
   rows.push({title:s.title,round,mode:s.mode,fingerprint:'fp-'+s.id,sample:s.id,
    a:take('A'),b:take(candidate),change:n<=5?'REGRESSED':'STABLE'})
  }
  if(data.swap)[rows[0],rows[1]]=[rows[1],rows[0]]
  const columns=['a','b'].map(k=>({compared:7,regressed:0,items:rows.map((r,i)=>({id:r[k].id,
   change:i<41&&(!data.removed||i!==3)?'不可判':'保持',reason:'合成判断',reused:false}))}))
  return {id,title:'演示 '+id,mode:'DIRECT',status:'COMPLETED',scope:'FIXED',paired:true,candidate:data.wrong?'B':candidate,
   plan:{title:'演示',samples:order,targets:letters,mode:'DIRECT',routeHash:'route',rules:'frozen',signature:'same',repeats},
   names:{A:'系统甲',B:'系统乙',C:'系统丙'},rows,scopeAnalysis:{columns}}
 }
 data.state=run=>({run,stamp:'sample-'+data.revision,eligible:true,tasks:[],opinions:[],rubrics:[]})
 data.history={batches,attempts:[]}
 return data
}
module.exports={fixture}
