import {arrangement} from './evaluate.js'
import {amount} from '../scope.js'

// 题单身份、独立性与运行后判断分列。没有“预检通过”等同于正式放行的布尔值。
export function readiness(facts,gate,plan=arrangement(facts)){
 const {benchmark:b,holdout:h}=facts
 const met=[],gaps=[],later=[]
 const range=b.available&&b.matched===120&&facts.samples.length===120&&!b.missing.length&&!b.extra.length
 if(!b.available)gaps.push('本机完整 120 题基准未就绪，身份待核对')
 else if(!range)gaps.push('当前基准匹配 '+b.matched+'/120，缺 '+b.missing.length+' 题，另有 '+b.extra.length+' 题不在基准内')
 else met.push('120 题身份齐全，仅表示范围满足')
 if(plan.columns.length<2)gaps.push('同题验收需至少两列，可在原报告中选择已完成的对照')
 if(facts.basis||facts.selection)gaps.push('含基线或指定投递，不能用引用或补跑证明每个配置都完成了整批新采')
 const first=plan.columns[0]
 for(const c of plan.columns){
  const n=c.distinct.size,alias=c.slot+' 版'
  const fresh=new Set(c.fresh.map(t=>t.sample))
  const unique=new Set(c.calls.map(t=>t.sample))
  if(!range||fresh.size!==120||c.fresh.length!==facts.samples.length*facts.repeats)
   gaps.push(alias+' 新发覆盖 '+fresh.size+' 题，需核对完整基准的每一题和每一遍')
  else met.push(alias+' 计划新采覆盖 120 题，重复 '+facts.repeats+' 遍')
  if(n<unique.size)gaps.push(alias+' 实际独立输入 '+n+'，存在重复或缺少输入依据')
  if(n<gate.minInputs)gaps.push(alias+' 独立输入 '+n+'，不足所选门槛 '+gate.minInputs)
  else met.push(alias+' 独立输入 '+n+'，达到所选数量门槛 '+gate.minInputs)
  if(c!==first){
   const unequal=c.calls.filter(x=>!x.input||x.input!==first.inputs[x.sampleIndex]).length
   if(unequal)gaps.push(alias+' 与 A 有 '+unequal+' 个题次的实际指令或编码不同')
  }
  if(c.fresh.length&&amount(c.unit)===null)gaps.push(alias+' 的预留费用待核对')
 }
 if(!facts.rules||!facts.routeHash)gaps.push('缺少统一线路或计分规则依据')
 else if(facts.currentRules&&facts.rules!==facts.currentRules)gaps.push('沿用历史判据 '+facts.rules+'，与当前规则 '+facts.currentRules+' 不同，请回到原报告核对')
 else met.push('计划共用线路和计分规则 '+facts.rules)
 if(b.seen.length)gaps.push('已有 '+b.seen.length+' 题有历史投递，不能作为未见样本')
 if(!h)gaps.push('留出和说话人状态未知，需排查来源交叉与既往曝光')
 else{
  if(h.grouped<facts.samples.length)gaps.push('另有 '+(facts.samples.length-h.grouped)+' 题留出状态未知')
  if(h.seen)gaps.push('已使用 '+h.seen+' 个录音组')
  if(h.overlap)gaps.push('同源或说话人交叉 '+h.overlap+' 组')
  if(h.unknownSpeakers)gaps.push('说话人未知 '+h.unknownSpeakers+' 题，只能核对录音来源')
  if(h.eligible)met.push('当前可申请 '+h.fresh+' 个留出组首测保护，仍需在提交时复核')
  else gaps.push('当前不具备整批首测保护条件')
 }
 if(gate.assessment==='TIMING')gaps.push('仅测时序，未验收回答内容，原话识别题不适用')
 else later.push('核对内容证据、有效回答、实播完整性和识别终稿。时序正常不能证明内容正确')
 later.push('核对独立输入达标率、退步、失败、待核、共同有效话轮和首声 P95')
 later.push((gate.minHearing==null?'复听数量门槛未启用':'至少复听 '+gate.minHearing+' 通')+
  (gate.hearingPolicy==='STRICT'?'，人工否决阻断，未决分歧待核':'，按覆盖与严重错误核查'))
 later.push(gate.maxCost==null?'已记录费用上限未启用，实付待回执':'已记录费用上限 $'+gate.maxCost+'，需完整回执，预留不能替代实付')
 return {range,met,gaps,later}
}
