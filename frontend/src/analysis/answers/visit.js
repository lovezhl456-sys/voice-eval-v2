// 搜索可能命中原话，原文只留在进程内。刷新后可按本页命中 ID 复原，不能用它推断别页命中项。
const terms=new Map()
let sequence=0
function snapshot(path,{query,...data},key){
 if(!query){
  terms.delete(key)
  return {path,data}
 }
 key??=performance.timeOrigin+'-'+(++sequence)
 terms.set(key,query)
 return {path,key,data}
}

export function readRange(){
 const saved=history.state?.answerVisit
 if(saved?.path!==location.hash){
  return location.hash.includes('?local=1')?{missing:true}:null
 }
 const query=terms.get(saved.key)||''
 return {...saved.data,query,missing:saved.data.missing||!!saved.key&&!query&&!saved.data.matchIds}
}

export function keepRange(data,marked,destination){
 const path=(destination||location.hash.split('?')[0])+(marked?'?local=1':'')
 history.replaceState({...history.state,answerVisit:snapshot(path,data,history.state?.answerVisit?.key)},'',path)
}

export function moveRange(route,filters){
 const path='#'+route+'?local=1'
 history.pushState({answerVisit:snapshot(path,filters)},'',path)
 window.dispatchEvent(new Event('hashchange'))
}

export function rangeError(saved,slot,groups,condition){
 if(!saved)return ''
 if(saved.missing)return '搜索原文仅在当前标签页可用，请返回原页重新输入或清空筛选。'
 if(saved.scope==='summary'&&!saved.pin)return '汇总选中的通话只适用于原清单，请返回原页或重新筛选。'
 if(saved.scope!=='summary'&&!condition(saved.scope))return '原筛选条件不可用，请重新选择。'
 if(saved.side&&!['A',slot].includes(saved.side))return '所选的 '+saved.side+' 版不在当前对照中，请返回原页或重新选择版本。'
 if(saved.group&&!groups.includes(saved.group))return '本批没有原来源分组，请重新选择。'
 return ''
}
