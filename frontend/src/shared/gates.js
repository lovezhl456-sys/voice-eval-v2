// 预检和原同题报告使用同一组字段。门槛是结果判断条件，不能作为执行预算或外发授权。
export const thresholds={minInputs:['最少独立输入',20],passPct:['最低达标率 %',80],regressions:['最多新增退步',0],
 failurePct:['执行失败上限 %',5],unknownPct:['待核上限 %',0],latencyDeltaMs:['首声 P95 最多增加 ms',300],
 maxCost:['已记录费用上限 USD',''],minHearing:['最少人工复听通数','']}
export const scopes={CONTENT:'内容与时序',TIMING:'仅测时序'}
export const hearingModes={STRICT:'人工否决阻断，分歧待核',COVERAGE:'仅检查覆盖及严重错误'}
export function defaults(){
 return {...Object.fromEntries(Object.entries(thresholds).map(([k,[,v]])=>[k,v===''?null:v])),assessment:'CONTENT',hearingPolicy:'STRICT'}
}
export function fields(gate=defaults()){
 return Object.entries(thresholds).map(([k,[label,val]])=>`<label>${label}<input type="number" step="${k==='maxCost'||k.endsWith('Pct')?'any':'1'}" min="${k==='minInputs'?1:0}" ${k.endsWith('Pct')?'max="100"':''} name="${k}" value="${Number.isFinite(gate[k])?gate[k]:''}" placeholder="不启用" ${val!==''?'required':''}></label>`).join('')
}
export function readGate(form){
 const gate=Object.fromEntries(Object.keys(thresholds).map(k=>{
  const value=form.elements[k].value
  return [k,value===''?null:Number(value)]
 }))
 gate.assessment=form.elements.assessment.value
 gate.hearingPolicy=form.elements.hearingPolicy.value
 return gate
}
