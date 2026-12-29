// 题次按用例、原遍次、指纹和输入身份核对。独立输入不按遍次重复计数。
function commonInputs(left,right){
 if(left.has(null)||right.has(null))return null
 let count=0
 for(const input of left)if(right.has(input))count++
 return count
}

export function deliveries(column){
 if(!column)return null
 const fresh=column.fresh.length,reused=column.calls.length-fresh
 const slots=new Set()
 if(reused)for(const call of column.calls)if(call.reuse)slots.add(call.origin?.slot||null)
 return {fresh,reused,slots:[...slots]}
}

// 同批只看 A 与所选候选的并集。不能用所有列的题次，也不能借此推断历史重叠。
export function withinBatch(a,b){
 const different=[]
 if(!a||!b)return {paired:null,total:null,intersection:null,different}
 let paired=0,total=a.byKey.size,unknown=false
 for(const [key,left]of a.byKey){
  const right=b.byKey.get(key)
  if(right&&(!left.input||!right.input))unknown=true
  if(right&&left.input&&left.input===right.input)paired++
  else different.push(left)
 }
 for(const [key,right]of b.byKey)if(!a.byKey.has(key)){different.push(right);total++}
 const intersection=a.missingInput||b.missingInput?null:commonInputs(a.distinct,b.distinct)
 return {paired:unknown?null:paired,total,intersection,different}
}

// lane 已按历史受检列映射到本次计划列。同一投递即使仅被引用也能对上身份，
// 但它不是新采。是否具备判据、是否能比较整批，均由原来的检查独立决定。
export function acrossBatches(lane,column){
 const {rows}=lane
 const prior=lane.issues?rows.length:null
 if(!column||prior===null)return {prior,current:column?.calls.length??null,matched:null,
  priorOnly:null,currentOnly:null,intersection:null,matches:[],removed:[],added:[],pending:rows,unverified:[]}
 const occupied=new Set(),inputs=new Set()
 const matches=[],removed=[],pending=[]
 for(const row of rows){
  inputs.add(row.old?.input||null)
  if(row.incomplete)pending.push(row)
  else if(row.state==='fresh'||row.state==='reused')matches.push(row)
  else{removed.push(row);continue}
  if(row.entry)occupied.add(row.entry)
 }
 const added=[],unverified=[]
 // 缺少原用例或遍次时，无法认定未对应上的新列条目一定是新增。
 const missingKey=pending.some(row=>!row.sample||!row.round)
 for(const call of column.calls){
  if(occupied.has(call))continue
  if(missingKey||!call.fingerprint||!call.input)unverified.push(call)
  else added.push(call)
 }
 const unknown=pending.length>0||unverified.length>0
 return {prior,current:column.calls.length,matched:unknown?null:matches.length,
  priorOnly:unknown?null:removed.length,currentOnly:unknown?null:added.length,
  intersection:column.missingInput?null:commonInputs(inputs,column.distinct),
  matches,removed,added,pending,unverified}
}
