// 准备耗时与回答速度分列。旧事件格式不符时保留空值，不能把沿用自检的间隔当成本通开销。
export function preparation(v){
 const events=v.take.result?.events||[]
 const single=type=>{
  const found=events.filter(e=>e.type===type)
  return found.length===1?found[0].text:null
 }
 const setup=/^会话设置到就绪 (\d{1,5}) ms，尚未送入客户声音$/.exec(single('realtime.setup'))
 const recent=!!single('realtime.probe.reused'),checked=!!single('realtime.preload')
 return {ms:setup?Number(setup[1]):null,probe:checked===recent?'':checked?'独立自检':'沿用近期自检'}
}

// 网关会抽样上报，最慢一帧不等于整通耗时，也不一定是模型日志中的最慢帧。
export function frameEvidence(v){
 const events=v.take.result?.events||[]
 function number(type,pattern){
  const found=events.filter(e=>e.type===type)
  const match=found.length===1&&pattern.exec(found[0].text)
  return match?Number(match[1]):null
 }
 const sample=number('realtime.frames',/^收到 [1-9]\d{0,6} 次帧统计，所报单帧最慢 (\d{1,7}) ms$/)
 const peak=number('realtime.frame.peak',/^统计窗口内单帧峰值 (\d{1,7}) ms(?:，首次随第 [1-9]\d{0,9} 帧上报)?$/)
 const valid=[sample,peak].filter(v=>v!==null&&v<=3600000)
 return {frame:valid.length?Math.max(...valid):null,peak:peak!==null&&peak<=3600000?peak:null,
   idle:number('realtime.idle',/^上通已释放，通话前等待 (\d{1,6}) ms$/)}
}

const median=xs=>{
 if(!xs.length)return null
 const ordered=[...xs].sort((a,b)=>a-b)
 return (ordered[(xs.length-1)>>1]+ordered[xs.length>>1])/2
}
export function performanceStats(calls){
 const mapped=new Map(calls.map(v=>[v,preparation(v)]))
 const groups=new Map()
 for(const [v,value] of mapped){
  if(!groups.has(v.side))groups.set(v.side,{times:[],checks:0,reuses:0,gaps:[],frames:[],idle:[]})
  const row=groups.get(v.side)
  const sample=frameEvidence(v)
  if(sample.frame!=null)row.frames.push(sample.frame)
  if(sample.idle!=null)row.idle.push(sample.idle)
  if(value.ms!==null)row.times.push(value.ms)
  if(value.probe==='独立自检')row.checks++
  if(value.probe==='沿用近期自检')row.reuses++
  if(v.scan.assistant?.maxGapMs!=null)row.gaps.push(v.scan.assistant.maxGapMs)
 }
 const diffs=[],warm=[]
 for(const pair of new Set(calls.map(v=>v.pair))){
  if(pair.versions.length!==2)continue
  const [left,right]=pair.versions
  const a=mapped.get(left),b=mapped.get(right)
  if(left.side!=='A'||a?.ms==null||b?.ms==null)continue
  diffs.push(b.ms-a.ms)
  if(b.probe==='沿用近期自检')warm.push(b.ms-a.ms)
 }
 return {groups,diffs,warm}
}

export function performanceTable(calls,sides,open=(items,label)=>label){
 const {groups,diffs,warm}=performanceStats(calls)
 if(![...groups.values()].some(g=>g.times.length||g.gaps.length||g.frames.length||g.idle.length))return ''
 const cells=(label,value)=>'<tr><td>'+label+'</td>'+sides.map(s=>'<td>'+value(groups.get(s),calls.filter(v=>v.side===s))+'</td>').join('')+'</tr>'
 const ms=n=>n==null?'—':n+' ms'
 const paired=(name,arr)=>arr.length?name+' '+arr.length+' 对，中位差 '+ms(median(arr))+'。':''
 return `<h3>连接准备与播报连续性</h3>
  <table><thead><tr><th>当前筛选</th>${sides.map(s=>'<th>'+(/^[A-E]$/.test(s)?s:'—')+'</th>').join('')}</tr></thead>
   <tbody>${cells('留有准备耗时',g=>g.times.length+' 通')}
   ${cells('设置到就绪中位数',g=>ms(median(g.times)))}
   ${cells('本通自检 / 沿用近期自检',g=>g.checks+' / '+g.reuses)}
   ${cells('上通释放等待 · 有记录 / 最长',(g,r)=>g.idle.length?open(r.filter(v=>frameEvidence(v).idle!=null),g.idle.length+' 通 / '+ms(Math.max(...g.idle))):'—')}
   ${cells('有窗口峰值记录 / 有帧统计',(g,r)=>{
    const covered=r.filter(v=>frameEvidence(v).peak!=null)
    return g.frames.length?open(covered,covered.length+' / '+g.frames.length):'—'
   })}
   ${cells('报告的最慢单帧',(g,r)=>g.frames.length?open(r.filter(v=>frameEvidence(v).frame===Math.max(...g.frames)),ms(Math.max(...g.frames))):'—')}
   ${cells('报告单帧 ≥ 1 秒 / 有统计',(g,r)=>g.frames.length?open(r.filter(v=>frameEvidence(v).frame>=1000),g.frames.filter(x=>x>=1000).length+' / '+g.frames.length):'—')}
   ${cells('内部空白 ≥ 1 秒 / 可测',(g,r)=>g.gaps.length?open(r.filter(v=>v.scan.assistant?.maxGapMs>=1000),g.gaps.filter(n=>n>=1000).length+' / '+g.gaps.length):'—')}
   ${cells('最长内部空白',(g,r)=>{
    if(!g.gaps.length)return '—'
    const longest=Math.max(...g.gaps)
    return longest>=1000?open(r.filter(v=>v.scan.assistant?.maxGapMs===longest),ms(longest)):ms(longest)
   })}</tbody>
  </table>
  <p class="small">${paired('对照版本减 A 版，逐题配对',diffs)}${paired('其中对照版本沿用自检',warm)}
  连接准备在送音前，含本通自检。上通释放等待单列。最慢单帧取已报当帧和窗口峰值中的最大值。旧记录可能只有抽样，最后一次上报后的帧也可能遗漏。内部空白不含首尾静音。点下划线可复听，不据此改判。</p>`
}
