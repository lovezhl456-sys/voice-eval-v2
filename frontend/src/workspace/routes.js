const titles={home:'总览',new:'新建评测',jobs:'评测任务',library:'用例库',report:'评测报告',trace:'时间轴',calls:'通话记录',issues:'问题追踪',
 insight:'评测分析',labels:'语料标注',listen:'同题复听',regression:'回归计划',validation:'专项验证',compare:'对比与验收',
 trends:'版本趋势',study:'对练报告',live:'实时对话',phone:'电话接入',models:'模型中心',targets:'语音系统',
 probes:'拨测记录',probeTargets:'拨测地址',probeTarget:'编辑地址',probeFlows:'固定流程',probeFlow:'流程草稿',probeCall:'通话',
 probePlans:'定期任务',probePlan:'编辑计划',probeTask:'执行监测',probeDial:'发起一通',probeLog:'运行日志'}
export const isProbe=path=>/^probe(?:s|Targets?|Flows?|Call|Plans?|Task|Dial|Log)(?:\/|$)/.test(path)
export function pageKey(path){
 const [kind,id,part]=path.split('?')[0].split('/')
 if(kind==='report')return 'report/'+id+'?vs='+(new URLSearchParams(path.split('?')[1]).get('vs')||'B')
 if(kind==='trace'||kind==='calls'&&id&&id!=='batch')return kind+'/'+id
 if(kind==='calls')return id==='batch'?'calls/batch/'+part:'calls'
 if(kind==='insight')return [kind,id,part].filter(Boolean).join('/')
 if(kind==='issues')return [kind,id,part].filter(Boolean).join('/')
 if(kind==='library')return kind
 return path
}
export function titleFor(path){
 const [key,id,rev]=path.split('?')[0].split('/')
 const label=titles[key]||document.querySelector('#section')?.textContent||'工作台'
 if(['report','trace','probeCall','probeTask','probeLog','probeTarget','probeFlow','probePlan'].includes(key)&&id)return label+' '+id.slice(0,7)+(key==='probeFlow'&&rev?' v'+rev:'')
 if(key==='calls'&&id&&id!=='batch')return '通话 '+id.slice(0,7)
 return label
}
// 只保留原页面明确声明的浏览位置，授权、请求体和凭据不进入工作区。
const keys=['voicePosition','voiceOrigin','callQueue','listVisit','visibleKeys','issuePage','issueWindow','choice','choiceView','inspection','pairReview','insightPage','traceScope']
export function viewState(state){
 return Object.fromEntries(keys.filter(k=>state?.[k]!=null).map(k=>[k,state[k]]))
}
