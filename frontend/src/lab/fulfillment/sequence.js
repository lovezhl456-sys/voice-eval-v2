// 只保留当前动作允许的字段。修改动作后，不能沿用另一动作隐藏的提交参数。
export const usesTool=action=>action==='SUBMIT'||action==='ROLLBACK'
export const needsObject=action=>usesTool(action)||[
 'CONFIRM','SAY_SUBMIT','SAY_DONE','PLAY_DONE','OFFER','SAY_OFFER','PLAY_OFFER'
].includes(action)

export function stepFrom({action,object,key,receipt}){
 return {
  action,object:needsObject(action)?object:null,
  key:usesTool(action)?key.trim():null,
  receipt:usesTool(action)?receipt:null
 }
}

// 新增请求默认不复用已有请求号，手动输入相同编号可检验重试。
export function unusedKey(steps){
 const used=new Set(steps.map(s=>s.key))
 let next=1
 while(used.has('r'+next))next++
 return 'r'+next
}

export function moveStep(steps,from,to){
 const items=steps.slice()
 if(from<0||from>=items.length||to<0||to>=items.length)return items
 const [step]=items.splice(from,1)
 items.splice(to,0,step)
 return items
}

export function actor(action){
 if(['CONFIRM','CANCEL','INTERRUPT'].includes(action))return '客户'
 if(usesTool(action))return '工具'
 if(action.startsWith('PLAY_'))return '播出'
 return '助手'
}
