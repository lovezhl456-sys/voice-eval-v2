export const factors={NOISE:'加白噪声',DROP:'整帧静音',MULAW:'电话编码 · PCMU'}
export const defaults={kind:'NOISE',rate:40,level:3000,seed:42}

export function selection(sources){
 const total=sources.reduce((sum,s)=>sum+s.durationMs,0)
 let warning=''
 if(!sources.length||sources.length>8)warning='请选 1 至 8 段原声'
 else if(sources.some(s=>s.durationMs>30000))warning='每段原声不能超过 30 秒'
 return {total,warning,needsConsent:sources.some(s=>!s.demo)}
}

export function inputFrom(form,sources){
 const {warning,needsConsent}=selection(sources)
 if(warning)throw Error(warning)
 if(needsConsent&&!form.elements.authorized.checked)throw Error('请先确认原声处理权限')
 const {kind,rate,level,seed}=form.elements
 return {samples:sources.map(s=>s.id),kind:kind.value,rate:rate.valueAsNumber,
  level:kind.value==='NOISE'?level.valueAsNumber:0,seed:seed.valueAsNumber,
  authorized:needsConsent&&form.elements.authorized.checked}
}

export function percent(value){
 if(!Number.isFinite(value))return '—'
 if(value>0&&value<0.05)return '不足 0.05%'
 return value.toFixed(1)+'%'
}
export function difference(delta){
 if(!Number.isFinite(delta))return '—'
 const amount=Math.abs(delta)
 if(amount>0&&amount<0.05)return delta>0?'微增':'微降'
 return (delta>0?'+':delta<0?'−':'')+amount.toFixed(1)
}

export function reason(row){
 if(!row.hits.length)return '未触发'
 if(!row.common)return '无共同帧'
 return ''
}

const changed=row=>row.a.lost+row.a.gained+row.b.lost+row.b.gained>0
export const filters={
 all:['全部',()=>true],
 changed:['只看变化',changed],
 recovered:['曾恢复',row=>row.a.recovered+row.b.recovered>0],
 pending:['尚未恢复',row=>row.a.episodes>row.a.recovered||row.b.episodes>row.b.recovered],
 idle:['未触发',row=>!row.hits.length],
 excluded:['无共同帧',row=>row.hits.length>0&&!row.common]
}

// 脱敏导出只列组级计数与条件，不导出样本标识、题名、音频摘要或时间线。
export function exportRows(input,result){
 const summary=[['干扰','每帧概率 %','种子','白噪振幅上限','同源组','实际命中组','可比组','A 共同损失','B 共同损失','B 减 A 百分点'],
  [factors[input.kind],input.rate,input.seed,input.level||'—',result.groups,result.triggered,result.comparable,
   percent(result.lossA),percent(result.lossB),difference(result.delta)],[]]
 const header=['原声类别','时长 ms','总帧','抽中帧','实际命中帧','共同帧','A 共同损失','B 共同损失','B 减 A 百分点','A 恢复段','B 恢复段','比较范围']
 const rows=result.rows.map(r=>[r.demo?'合成':'授权原声',r.durationMs,r.frames,r.selected,r.hits.length,r.common,
  percent(r.lossA),percent(r.lossB),difference(r.delta),r.a.recovered,r.b.recovered,reason(r)||'可比'])
 return [...summary,header,...rows]
}
