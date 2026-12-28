import {app} from '../ui.js'
import {localOnly,localReason} from '../shared/local-asr.js'
import {amount} from './scope.js'

const cache=new WeakMap()
function index(list){
 let map=cache.get(list)
 if(!map||map.size!==list.length){
  map=new Map(list.map(x=>[x.id,x]))
  cache.set(list,map)
 }
 return map
}
export const sampleIndex=()=>index(app.samples)
export const targetIndex=()=>index(app.targets)
export const lookup=ids=>{
 const map=sampleIndex()
 return ids.map(id=>map.get(id)).filter(Boolean)
}
export function presets(){
 const map=sampleIndex()
 return app.sets.filter(g=>!g.paused&&g.samples.length&&g.samples.every(id=>map.has(id)))
}

export function targetReason(t,samples,mode){
 if(!t)return '原版本已缺失，请核对权限或移除缺失版本'
 if(!t.enabled)return '此版本已停用，请取消勾选或重新启用'
 if(amount(t.reserve)===null)return '单通预留待核对，请更新版本费用或改选系统'
 if(mode==='INBOUND')return t.modes.includes('LIVE')?'':'不支持实时接听，请选择交互型系统'
 if(localOnly(t))return localReason(samples,mode)
 if(t.kind==='WAV'&&samples.some(s=>s.fromLabel))return '整段 WAV 接口不支持标注题，请换用支持该判据的系统'
 if(t.kind==='WAV'&&mode!=='DIRECT')return '整段接口需切换到直接回放'
 if(t.kind==='SIP'&&mode==='DIRECT')return '请切换到 SIP / RTP 回放'
 const unsupported=samples.filter(s=>!t.modes.includes(s.mode))
 return unsupported.length?'不支持其中 '+unsupported.length+' 题的录音方式，请更换录音或系统':''
}

export function conflicts(plan,samples=lookup(plan.samples)){
 const map=targetIndex()
 const issues=[]
 if(samples.length!==plan.samples.length)issues.push('缺少 '+(plan.samples.length-samples.length)+' 题，请核对权限或重新选题')
 if(new Set(plan.samples).size!==plan.samples.length)issues.push('原题单有重复，请重新选题')
 if(!Number.isInteger(plan.repeats)||plan.repeats<1||plan.repeats>10)issues.push('请输入 1 至 10 的整数遍数')
 if(!['DIRECT','PHONE','PCMA','INBOUND'].includes(plan.mode))issues.push('评测方式已不可用，请重新选择')
 if(plan.samples.length>400||plan.samples.length*plan.targets.length*plan.repeats>2000)issues.push('每批最多 400 题、2,000 通，请减少选题、版本或重复次数')
 if(plan.selection&&(!plan.selection.job||!plan.selection.runs.length||new Set(plan.selection.runs).size!==plan.selection.runs.length))
  issues.push('原投递范围无效，请从原报告重新选择')
 if(plan.basis&&(!/^[A-E]$/.test(plan.basisSlot)||plan.targets.length>1))issues.push('基线列或候选范围无效，请从原报告重新核对')
 if(plan.mode==='INBOUND'&&(plan.repeats!==1||plan.basis||plan.selection||plan.targets.length>1))issues.push('接听只允许一个版本和一通来电，请重新进入电话接入')
 if(plan.targets.length>5||new Set(plan.targets).size!==plan.targets.length)issues.push('请选 1 至 5 个不同版本')
 plan.targets.forEach((id,i)=>{
  const reason=targetReason(map.get(id),samples,plan.mode)
  if(reason)issues.push(String.fromCharCode((plan.basis?66:65)+i)+' 版 · '+reason)
 })
 return issues
}
