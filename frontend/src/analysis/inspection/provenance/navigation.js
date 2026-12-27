// 只在来源链接上带公开坐标。搜索词、录音及筛选清单不进入地址。
import {esc,link} from '../../../ui.js'
import {scopeFor,scopeText} from './scope.js'
const valid=s=>/^[a-zA-Z0-9_-]{1,80}$/.test(s||'')
export function origin(){
 const q=new URLSearchParams(location.hash.split('?')[1])
 const job=q.get('fromJob'),candidate=q.get('fromVs'),slot=q.get('inspect'),baseline=q.get('prior')||''
 if(!valid(job)||!(/^[B-E]$/).test(candidate)||!['A',candidate].includes(slot)||baseline&&!valid(baseline))return null
 return {job,candidate,slot,baseline,...(q.get('fromPair')==='single'?{paired:false}:{}),tab:q.get('fromTab')==='verify'?'verify':'overview'}
}
export function sourceParams(o=origin()){
 if(!o)return ''
 return new URLSearchParams({fromJob:o.job,fromVs:o.candidate,inspect:o.slot,prior:o.baseline,fromTab:o.tab,...(o.paired===false?{fromPair:'single'}:{})}).toString()
}
export function comparisonParams(id,candidate){
 const params=new URLSearchParams(sourceParams())
 if(!params.size)return ''
 params.set('reportJob',id);params.set('reportVs',candidate)
 return '?'+params
}
export function viaReport(){
 const q=new URLSearchParams(location.hash.split('?')[1])
 const job=q.get('reportJob'),candidate=q.get('reportVs')
 return valid(job)&&/^[B-E]$/.test(candidate)?{job,candidate}:null
}
export function outbound(ctx,route){
 const s=scopeFor(ctx)
 return route+(route.includes('?')?'&':'?')+sourceParams({...s,tab:ctx.tab})
}
export function backTo(s){
 const q=new URLSearchParams({tab:s.tab||'verify',side:s.slot==='A'?'a':'b'})
 if(s.baseline)q.set('base',s.baseline)
 return 'insight/'+s.job+'/'+s.candidate+'?'+q
}
export function sourceNote(id,mode,candidate){
 const s=origin()
 if(!s)return ''
 const changed=id!==s.job||candidate&&s.candidate!==candidate
 const note=mode==='compare'?'已进入对比与验收。上方结论按所选全部列计算，筛选只限制明细。此处的 A 是对照列，不是较早批次。':
  '已进入原报告。总数按本报告所选列计算，未沿用分析页的明细筛选。'
 return '<div class="panel pad ix-origin" role="note"><div><strong>来自评测分析　'+esc(scopeText(s))+'</strong><p>'+
  (changed?'当前批次或候选列与来源不同。':'')+note+'</p></div>'+link(backTo(s),'返回来源范围','back','text')+'</div>'
}
