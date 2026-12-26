// 覆盖按选题统计。独立输入由后端沿用报告的投递条件去重，不把题次或遍数当成样本。
const groups={WAIT:'等待',PAUSE:'等待',WAIT_REPLY:'等待',STOP:'打断',CONTINUE:'附和',ASR:'原话识别',REPLY:'单轮'}
const modes={BARGE:'打断',BACKCHANNEL:'附和',HOLD:'等待',MULTI:'多轮',SINGLE:'单轮'}
const languages={zh:'中文',cmn:'中文',en:'英语',id:'印尼语',es:'西班牙语',fr:'法语',de:'德语',ar:'阿拉伯语',hi:'印地语',
 it:'意大利语',ja:'日语',ko:'韩语',nl:'荷兰语',pt:'葡萄牙语',th:'泰语',tr:'土耳其语',vi:'越南语'}
export function matrix(samples,details){
 const columns=['单轮','多轮','打断','附和','等待','原话识别']
 const rows=new Map(['中文','英语','印尼语'].map(name=>[name,new Map()]))
 for(const sample of samples){
  const code=details.languages[sample.id]
  const language=Object.hasOwn(languages,code)?languages[code]:code||'未注明'
  const group=groups[sample.labelScope]||modes[sample.mode]||'其他'
  if(!columns.includes(group))columns.push(group)
  if(!rows.has(language))rows.set(language,new Map())
  const row=rows.get(language)
  row.set(group,(row.get(group)||0)+1)
 }
 return {columns,rows:[...rows].map(([language,map])=>({language,counts:columns.map(key=>map.get(key)||0),
  total:[...map.values()].reduce((sum,n)=>sum+n,0)}))}
}
export const instructed=t=>['CASCADE','FISH','STREAM'].includes(t?.kind)
export function independent(coverage,targets){
 if(!coverage||targets.some(t=>!t))return null
 const values=targets.length?targets.map(t=>instructed(t)?coverage.prompted:coverage.plain):[coverage.plain,coverage.prompted]
 if(!values.every(n=>Number.isSafeInteger(n)&&n>=0))return null
 const min=Math.min(...values),max=Math.max(...values)
 return {min,max,text:min===max?String(min):min+'–'+max}
}

// 不把空字符串、无效数字或缺项显示成免费。
export function amount(value){
 if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return null
 const n=Number(value)
 return Number.isFinite(n)&&n>=0?n:null
}

// 复测可能只含某题的某一遍。已展开的题次优先于原计划的重复次数。
function attemptsPerVersion(plan,coverage){
 if(plan.mode==='INBOUND')return 1
 if(plan.steps){
  const attempts=plan.steps.map(step=>step.sample+'@'+step.round)
  return new Set(attempts).size
 }
 if(!plan.basis)return plan.samples.length*plan.repeats
 if(plan.selection?.job===plan.basis)return plan.selection.runs.length
 return coverage?.basisAttempts||null
}

function callCounts(plan,targetCount,perVersion){
 const {steps,basis,selection}=plan
 const versions=targetCount+(basis?1:0)
 if(steps){
  const fresh=steps.filter(step=>!step.reuse).length
  const baseline=basis?steps.length:0
  return {fresh,reused:steps.length-fresh+baseline,versions}
 }

 let fresh=0,reused=0
 if(targetCount){
  if(selection)fresh=selection.runs.length
  else fresh=perVersion==null?null:perVersion*targetCount
 }
 if(selection||basis)reused=perVersion==null?null:perVersion*versions-fresh
 return {fresh,reused,versions}
}

// 多版本补跑在预检前只有执行编号，不能把选中通数重复计给每个版本。
function callsByTarget(plan,targets,perVersion){
 const counts=new Map()
 if(plan.steps){
  for(const step of plan.steps){
   if(!step.reuse)counts.set(step.target,(counts.get(step.target)||0)+1)
  }
  return counts
 }
 let count=perVersion
 if(plan.selection)count=targets.length>1?null:plan.selection.runs.length
 for(const target of targets)counts.set(target?.id,count)
 return counts
}

export function totals(plan,targets,coverage){
 const perVersion=attemptsPerVersion(plan,coverage)
 const {fresh,reused,versions}=callCounts(plan,targets.length,perVersion)
 const calls=callsByTarget(plan,targets,perVersion)
 let microDollars=0,unknown=0,external=0
 for(const target of targets){
  const count=calls.get(target?.id)
  if(count===undefined||count===0)continue
  if(target?.external&&count)external+=count
  const price=amount(target?.reserve)
  if(count==null||price===null)unknown++
  else microDollars+=Math.round(price*1e6)*count
 }
 const estimate=unknown?null:microDollars/1e6
 const reserve=plan.estimate==null?estimate:amount(plan.estimate)
 return {fresh,reused,perVersion,versions,unknown,external,reserve}
}
