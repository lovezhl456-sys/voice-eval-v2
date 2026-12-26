// 综合指标只取这一版音轨的人工意见和确定的静音。旧版“直接回应”没有核对完整性。
export const choices={
 COMPLETE:'完整回应了需求',NECESSARY:'提出了必要的澄清',GENERAL:'泛答或仅应声',
 OFF_TOPIC:'答非所问',UNKNOWN:'听不清或无法判断',NO_AUDIO:'没听到回答',PARTIAL:'只答部分或漏了条件',
 CHECK_TASK:'需核对是否要求实答'
}
export const opinions={...choices,DIRECT:'回应了问题（旧口径）',CLARIFY:'追问或说明限制（旧口径）'}
export const compareCode=k=>k==='COMPLETE'?'DIRECT':k==='NECESSARY'?'CLARIFY':k
// 实答题的 WRONG 表示文本未命中。只在原记录确有窗内起声时计入按时，识别题不适用。
export function timely(v){
 const result=v.take.result
 if(['TIMELY','PASS'].includes(result?.verdict))return true
 return v.scan.action==='REPLY'&&result?.verdict==='WRONG'&&
  Number.isFinite(result.firstMs)&&result.firstMs>=0&&result.firstMs<=3000
}
export function quality(v){
 if(!v.scan.required)return 'na'
 if(!v.scan.evidence)return 'pending'
 const h=v.human?.decision
 if(h==='UNKNOWN'||h==='CHECK_TASK')return 'pending'
 if(['PARTIAL','GENERAL','OFF_TOPIC','NO_AUDIO'].includes(h))return 'miss'
 if(v.scan.assistant?.state==='SILENT'&&v.scan.assistant?.peak===0)return 'miss'
 if(h==='COMPLETE'||h==='NECESSARY')return 'ok'
 return 'pending'
}
export const qualityName=v=>({na:'无需回答',ok:'已确认有效',miss:'未有效回答',pending:'内容待核'})[quality(v)]
// 人工意见只确认内容，不能补全时序。仅用有明确原判的通话做综合比较。
export const timingPending=v=>v.scan.required&&!timely(v)&&
 !['EARLY','LATE','SILENT','WRONG'].includes(v.take.result?.verdict)
function combined(v){
 if(timingPending(v))return 'pending'
 const content=quality(v)
 return content==='ok'&&!timely(v)?'miss':content
}
export const joint=v=>combined(v)==='ok'
export const jointLabel=v=>({na:'',ok:'是',miss:'否',pending:'待核'})[combined(v)]
const comparable=v=>['ok','miss'].includes(combined(v))
// 抢答但答到主题，改成等完才答却偏题时，两侧的综合分都不通过。单列此类内容损失。
export function contentLoss(v){
 if(v.side==='A'||v.pair?.versions.length!==2)return ''
 const [a]=v.pair.versions
 if(a.side!=='A'||![a,v].every(x=>x.scan.required&&x.scan.evidence))return ''
 if(quality(a)==='ok'&&quality(v)==='miss')return 'confirmed'
 if(a.human||v.human||!a.sameJudge||!v.sameJudge||!a.complete?.judge||
   a.complete.judge!==v.complete?.judge)return ''
 const labels=x=>[x.complete,x.other].map(t=>t?.result?.advice?.status)
 const next=labels(v)
 return labels(a).every(s=>s==='DIRECT')&&next.some(s=>['OFF_TOPIC','PARTIAL','GENERAL'].includes(s))&&
   !next.some(s=>['DIRECT','CLARIFY'].includes(s))?'suggested':''
}
export function changes(v){
 if(v.side==='A'||v.pair.versions.length!==2)return ''
 const a=v.pair.versions[0]
 if(a.side!=='A'||![a,v].every(comparable))return ''
 if(joint(a)===joint(v))return ''
 return joint(v)?'fixed':'lost'
}
export const missedDetail=v=>v.scan.required&&(v.human?v.human.decision==='PARTIAL':
 [v.complete,v.other].some(t=>t?.result?.advice?.status==='PARTIAL'))
export const generic=v=>v.scan.required&&(v.human?v.human.decision==='GENERAL':
 [v.complete,v.other].some(t=>t?.result?.advice?.status==='GENERAL'))
// 语句形态只用于提醒回看原题，疑问标记、断句和转写都可能出错。
export function checkTask(v){
 if(!v.scan.required)return false
 if(v.human)return v.human.decision==='CHECK_TASK'
 if([v.complete,v.other].some(t=>t?.result?.advice?.code==='CONTEXT'))return true
 const text=v.text?.customer?.text?.trim()
 return !!(text&&/[\u4e00-\u9fff]/.test(text)&&(generic(v)||missedDetail(v))&&
  !/[?？]|吗|呢|请|怎么|怎样|为什|什么|哪个|哪些|哪里|如何|多[少久大长]|几[个时点]|能否|能不能|是否|帮我|想[问知咨]|需要/.test(text))
}
export const withdrawal=v=>v.scan.required&&v.take.result?.verdict==='SILENT'&&
 v.take.result.events?.some(e=>['realtime.gate.revoked','realtime.gate.withdrawn'].includes(e.type))
export function stats(items){
 const rows=items.filter(v=>v.scan.required)
 const count=fn=>rows.filter(fn).length
 return {n:rows.length,timing:count(timely),ok:count(v=>quality(v)==='ok'),both:count(joint),
  miss:count(v=>quality(v)==='miss'),pending:count(v=>quality(v)==='pending'),human:count(v=>v.human),
  partial:count(missedDetail),general:count(generic),expectation:count(checkTask),zero:count(v=>v.scan.assistant?.state==='SILENT')}
}
export function common(calls){
 const included=new Set(calls)
 const pairs=[...new Set(calls.map(v=>v.pair))].map(p=>p.versions)
  .filter(p=>p.length===2&&p[0].side==='A'&&p.every(v=>included.has(v)&&comparable(v)))
 return {pairs,fixed:pairs.filter(([,v])=>changes(v)==='fixed').map(([,v])=>v),
  lost:pairs.filter(([,v])=>changes(v)==='lost').map(([,v])=>v)}
}
const ratio=(n,total)=>total?n+' / '+total:'—'
export function qualityTable(calls,sides,open=(items,label)=>label){
 if(!calls.some(v=>v.scan.required))return ''
 const by=sides.map(key=>calls.filter(v=>v.side===key&&v.scan.required))
 const summary=by.map(stats),groups=common(calls)
 const line=(title,show)=>'<tr><td>'+title+'</td>'+summary.map((s,i)=>'<td>'+show(s,by[i])+'</td>').join('')+'</tr>'
 const pick=(all,test,label)=>open(all.filter(test),label)
 const confirmed=(rows,k)=>{
  if(!rows.length)return '—'
  const measure=k==='both'?combined:quality
  const ok=rows.filter(x=>measure(x)==='ok'),pending=rows.filter(x=>measure(x)==='pending')
  if(!pending.length)return open(ok,ratio(ok.length,rows.length))
  return (ok.length?open(ok,'已确认 '+ok.length)+' · ':'')+open(pending,'待核 '+pending.length+' 通')+'（共 '+rows.length+' 通）'
 }
 const perAction=action=>(s,sub)=>confirmed(sub.filter(v=>v.scan.action===action),'both')
 const button=(items,word)=>open(items,word+' '+items.length+' 对')
 const selected=new Set(calls)
 const losses=calls.filter(x=>contentLoss(x)&&selected.has(x.pair.versions[0]))
 const flagged=losses.filter(x=>contentLoss(x)==='suggested')
 const known=losses.filter(x=>contentLoss(x)==='confirmed')
 return `<h3>时序与回答质量</h3><table><thead><tr><th>按应答通话统计</th>${sides.map(s=>'<th>'+(/^[A-E]$/.test(s)?s:'—')+'</th>').join('')}</tr></thead>
  <tbody>${line('按时',(v,r)=>pick(r,timely,ratio(v.timing,v.n)))}
  ${calls.some(timingPending)?line('时序待核或缺结果',(v,r)=>pick(r,timingPending,r.filter(timingPending).length)):''}
  ${line('已确认有效',(v,r)=>confirmed(r,'ok'))}
  ${line('<strong>按时且有效</strong>',(v,r)=>'<strong>'+confirmed(r,'both')+'</strong>')}
  ${line('　等待后接话',perAction('WAIT'))}${line('　直接接话',perAction('REPLY'))}
  ${line('未有效回应',(v,r)=>pick(r,x=>quality(x)==='miss',v.miss))}${line('已有人工意见',(v,r)=>pick(r,x=>x.human,ratio(v.human,v.n)))}
  ${line('漏条件线索 / 泛答线索',(v,r)=>pick(r,missedDetail,v.partial)+' / '+pick(r,generic,v.general))}
  ${line('助手全程零信号',(v,r)=>pick(r,x=>x.scan.assistant?.state==='SILENT',v.zero))}
  ${line('需核对是否要求实答',(v,r)=>pick(r,checkTask,v.expectation))}
 </tbody></table>
 <p class="small">点带下划线的数字可回听对应通话。完整回应和必要澄清计为有效。明确无声计为未答。初筛、未决和旧口径的肯定意见不计作已确认有效。时序或内容未决时，综合结果待核，仍在分母。重复回放按通数计。</p>
 ${sides.length!==2?'':groups.pairs.length?`<p>双方均可判的 ${groups.pairs.length} 对中，按时且有效的变化为 ${button(groups.fixed,'修复')}，${button(groups.lost,'退步')}。</p>`:'<p class="small">尚无双方均可判的题次，暂不计算内容修复和退步。</p>'}
 ${losses.length?`<p class="small">单看回答内容，${[known.length&&button(known,'由有效变为未答好'),flagged.length&&button(flagged,'待核的退步线索')].filter(Boolean).join('，')}。初筛线索需听原声确认。</p>`:''}`
}
