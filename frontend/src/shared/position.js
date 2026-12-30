// 位置属于浏览器的这一次访问。只有原控件和原记录同时匹配时才恢复，不能按行序号猜测。
const selector='main :is(.table-wrap,.ix-table,.ix-case) :is(a[href^="#"],[data-ix^="call:"],[data-ix^="prior:"]), #ixTable tr[data-row-key][tabindex]'
const identity=el=>el.getAttribute('href')||el.dataset.ix||'row'
const record=el=>el.closest('[data-row-key]')?.dataset.rowKey||''
const container=el=>el.closest('.table-wrap,.ix-table,.ix-case')
// 只关联从当前工作台列表正常打开的同标签页记录。独立打开的链接仍走原有默认入口。
let departing
function sourceFor(from){
 if(from.startsWith('#insight/'))return '返回评测分析'
 if(from.startsWith('#trace/'))return '返回原时间轴'
 if(from.startsWith('#validation/media/'))return '返回实验记录'
 if(from.startsWith('#report/'))return '返回报告明细'
 if(/^#compare(?:[/?]|$)/.test(from))return '返回对比明细'
 if(/^#calls(?:\/batch\/|\?|$)/.test(from))return '返回通话列表'
}
function rememberSource(anchor){
 const from=location.hash,to=anchor?.getAttribute('href')
 departing=null
 if(!to||from===to)return
 const media=/^#validation\/media\/(?:run|call)~/.test(to)
 if(!media&&!/^#(?:trace|calls)\/(?!batch\/)/.test(to))return
 if(!media&&from.startsWith('#trace/'))return
 const name=sourceFor(from)
 if(name){
  departing={from,to,name,steps:1,queue:history.state?.callQueue,workTab:history.state?.workTab}
  return
 }
 const previous=history.state?.voiceOrigin
 if(previous?.to===from&&from.startsWith('#calls/')&&to.startsWith('#calls/')){
  departing={...previous,to,steps:previous.steps+1,workResumed:previous.workResumed||!!history.state?.workResumed}
 }
}
export function rememberRow(event){
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button>0)return
 if(event.type==='click')rememberSource(event.target.closest('a[href]'))
 const control=event.target.closest(selector)
 if(!control||event.type==='focusin'&&!control.closest('#ixRoot'))return
 const box=container(control)
 const mark={path:location.hash,control:identity(control),row:record(control),top:box.scrollTop,left:box.scrollLeft,
  offset:control.getBoundingClientRect().top-box.getBoundingClientRect().top,y:window.scrollY}
 history.replaceState({...history.state,voicePosition:mark},'')
}
// 目的页的历史条目一建立就保存入口。详情请求可能失败，重试按钮会触发下一次点击。
export function attachOrigin(){
 if(departing?.to===location.hash){
  history.replaceState({...history.state,voiceOrigin:departing},'')
 }
 departing=null
}
export function returnPoint(){
 const origin=history.state?.voiceOrigin
 return origin?.to===location.hash&&sourceFor(origin.from)?origin:null
}
// 同题切侧沿用进入时的列表及锚点，后退仍可逐步查看前一侧。
export function switchTrace(route){
 const previous=returnPoint()
 const to='#'+route
 if(previous&&location.hash.startsWith('#trace/')&&location.hash!==to)
  departing={...previous,to,steps:previous.steps+1,workResumed:previous.workResumed||!!history.state?.workResumed}
 location.hash=route
}
export function followReturn(event,jumpToOrigin){
 const anchor=event.target.closest('a.voiceReturn')
 if(!anchor||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button>0)return false
 const point=returnPoint()
 if(!point||point.from!==anchor.getAttribute('href'))return false
 if((history.state.workResumed||point.workResumed)&&point.workTab){
  if(!jumpToOrigin?.(point.workTab,point.from))return false
  event.preventDefault()
  return true
 }
 event.preventDefault()
 history.go(-point.steps)
 return true
}
export function restoreRow(main,initial=true){
 const mark=history.state?.voicePosition
 const match=mark?.path===location.hash&&!main.querySelector('.ix-scope-alert,[data-scope-change]')&&
  Array.from(main.querySelectorAll(selector)).find(el=>identity(el)===mark.control&&record(el)===mark.row)
 if(!match){
  if(initial){window.scrollTo(0,0);main.focus({preventScroll:true})}
  return false
 }
 const box=container(match)
 box.scrollTop=mark.top;box.scrollLeft=mark.left
 box.scrollTop+=match.getBoundingClientRect().top-box.getBoundingClientRect().top-mark.offset
 window.scrollTo(0,mark.y)
 match.focus({preventScroll:true})
 const rect=match.getBoundingClientRect(),bounds=box.getBoundingClientRect()
 if(rect.bottom>Math.min(innerHeight,bounds.bottom)+1||rect.top<Math.max(0,bounds.top)-1)
  match.scrollIntoView({block:'nearest',inline:'nearest'})
 return true
}
