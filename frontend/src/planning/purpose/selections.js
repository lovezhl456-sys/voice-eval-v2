// 原错题入口与专项预览共用同一顺序。按用例排题，覆盖和证据按原遍次计算。
export function issue(call){
 return !!call&&(!call.done||call.early||['MISSED','MISSTOP','LATE','SILENT','WRONG'].includes(call.v)||call.invalidAnswer)
}
export function choose(rows,side,earlyOnly=false){
 const bad=rows.filter(r=>earlyOnly?r[side]?.early:issue(r[side]))
 const ids=new Set(bad.map(r=>r.sample))
 const correct=rows.filter(r=>r.normal&&!ids.has(r.sample))
 const controls=[],missing=[]
 // 同类正常题不重复使用，不能以另一类等待题补足名额。
 for(const risk of bad){
  const next=correct.find(r=>risk.group&&r.group===risk.group&&!ids.has(r.sample))
  if(!next)missing.push(risk)
  else{ids.add(next.sample);controls.push(next)}
 }
 return {ids:[...ids],bad,controls,missing}
}
export function focusSets(rows,side,paired=rows.some(r=>r.b)){
 const cell=c=>c&&({done:c.status==='DONE',early:c.verdict==='EARLY',v:c.verdict,invalidAnswer:c.invalidAnswer})
 const clean=c=>c?.status==='DONE'&&c.audio&&['TIMELY','PASS'].includes(c.verdict)
 const list=rows.map((r,i)=>({sample:r.sample,group:r.group,number:i+1,round:r.round,
  a:cell(r.a),b:cell(r.b),normal:clean(r.a)&&(!paired||clean(r.b))}))
 const full=choose(list,side),only=choose(list,side,true)
 return {focus:full.ids,only:only.ids,controls:only.controls,missing:only.missing,bad:full.bad,
  normal:list.filter(r=>r.normal),all:[...new Set(list.map(r=>r.sample))]}
}

// 换题后按实际已安排的原题次重新分配。未选、仅引用或缺另一侧不能算作此次的新对照。
export function plannedControls(sets,lanes){
 const checked=lanes.filter(l=>l.issues)
 const controls=[],controlGaps=[],used=new Set()
 if(sets){
  const normal=sets.normal.filter(x=>checked.every(l=>l.rows[x.number-1].state==='fresh'))
  for(const item of [...sets.controls,...sets.missing]){
   const candidate=normal.find(x=>x.group===item.group&&!used.has(x.sample))
   if(candidate){used.add(candidate.sample);controls.push(candidate)}
   else controlGaps.push(item)
  }
 }
 return {controls,controlGaps}
}
