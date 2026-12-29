import {clear,lane} from './selection.js'

export const address=(id,vs,tab='overview',params={})=>'insight/'+id+'/'+vs+'?'+new URLSearchParams({tab,...params})
const localLoss='当前标签页缺少原搜索条件。为避免扩大复测范围，暂不显示结果。请回原标签页或清空筛选。'
export function restore(params,tabs,state,path){
 const q=new URLSearchParams(params),saved=state?.inspection
 const memory=saved?.path===path?saved:null
 const f={...clear(),state:q.get('state')||'',group:q.get('group')||'',side:q.get('lane')||'',page:Number(q.get('page')||1)}
 if(q.get('reason'))f.reason=q.get('reason')
 let invalid=''
 if(!['','hit','in','out'].includes(f.state)||!Number.isSafeInteger(f.page)||f.page<1||
   !['a','b',null].includes(q.get('side')))invalid='原筛选参数无效，请重新核对。'
 if(q.has('local')){
  if(!memory?.search)invalid=localLoss
  else f.q=memory.search
 }
 return {tab:Object.hasOwn(tabs,q.get('tab'))?q.get('tab'):'overview',side:q.get('side')==='b'?'b':'a',
  step:q.get('step')||'',stage:q.get('stage')||'',change:q.get('change')||'',life:q.get('life')||'',cal:q.get('cal')||'',
  metric:q.get('metric')||'all',base:q.get('base')||'',filters:f,invalid:invalid||memory?.invalid||'',expected:memory?.selection||null,
  privateMissing:q.has('local')&&!f.q}
}
export function current(ctx){
 const {view:v,filters:f}=ctx
 const params={metric:ctx.metric!=='all'||ctx.tab==='records'?ctx.metric:'',
  state:f.state,reason:f.reason,group:f.group,lane:f.side,page:f.page>1?f.page:'',local:f.q||ctx.privateMissing?'1':'',
  base:ctx.base||ctx.prior?.job.id,side:lane(ctx)==='b'?'b':'',change:ctx.change,life:ctx.life,stage:ctx.stage,step:ctx.step,cal:ctx.cal}
 return address(v.job.id,v.candidate,ctx.tab,Object.fromEntries(Object.entries(params).filter(([,x])=>x)))
}
// 浏览器历史条目只在本标签页内回读。地址仅携带公开筛选，搜索内容不进入链接或下载。
export function remember(ctx){
 const path='#'+current(ctx)
 const state=history.state||{}
 const inspection={path,search:ctx.filters.q,selection:ctx.expected,invalid:ctx.invalid}
 const next={...state,inspection}
 if(state.voicePosition?.path!==path)delete next.voicePosition
 history.replaceState(next,'',path)
}
export function changeVersion(ctx,vs){
 const old=ctx.view.candidate
 const f={...ctx.filters}
 if(f.side===old)f.side=vs
 const metric=ctx.m[ctx.metric]?.lane===old?ctx.metric.slice(0,-1)+vs:ctx.metric
 const next={...ctx,filters:f,metric,view:{...ctx.view,candidate:vs}}
 return current(next)
}

// 切换候选或较早基线是一次有意的跨版本查看，保留兼容筛选，不复制旧清单和听点。
export function navigate(ctx,route){
 const path='#'+route
 history.pushState({inspection:{path,search:ctx.filters.q}},'',path)
 window.dispatchEvent(new Event('hashchange'))
}
