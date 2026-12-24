import {app,esc,chip,button,link,modes} from '../ui.js'

export const chineseNames={easyturn:'Easy Turn',humdial:'HumDial-FDBench',fdbzh:'Full-Duplex-Bench-zh',vcb:'VCB-Bench',speechfc:'SpeechFCEval'}
const notes={
 easyturn:'完整句后观察接话，未完句、等待请求和短附和检查是否误开口。',
 humdial:'保留整段真人录音。首问、追问分别核对，只有原回答与插话实际重叠时才计算让话时间。',
 fdbzh:'沿原声时间线检查句中停顿、接话、附和与打断。无实播重叠的片段需单独复听。',
 vcb:'多轮只向被测端发送客户原声。原助手历史和开放题参考留在本地，按轮复听。',
 speechfc:'仅核对口头工具选择。单候选和多操作题需人工复听，所有题目均不执行实际业务。'
}
export const chineseSuite=key=>key==='cn5'||Object.hasOwn(chineseNames,key)
const fmt=n=>n.toLocaleString('zh-CN')
export function sourcePicker(suites,facets,current,names){
 const keys=Object.keys(chineseNames).filter(k=>suites[k])
 const chinese=chineseSuite(current.suite)
 const selected=keys.filter(k=>current.suite==='cn5'||current.suite===k)
 const total=Object.values(suites).reduce((a,b)=>a+b,0)
 const amount=keys.reduce((v,k)=>v+suites[k],0)
 const ready=app.sets.find(g=>g.id==='cn8')
 const banner=keys.length?'<div class="cnHead spread"><div class="buttons">'+
  link('bench','全部 '+Object.keys(suites).length+' 套 · '+fmt(total),'library',chinese?'ghost':'selected')+
  link('bench/cn5','中文五套 · '+fmt(amount),'',chinese?'selected':'ghost')+'</div>'+
  (ready?button('use:cn8','中文五套 · 8 题','play','primary'):'')+'</div>':''
 const cards=(chinese?keys:Object.keys(suites)).map(k=>{
  const review=facets.filter(f=>f.suite===k).reduce((n,f)=>n+Number(f.review||0),0)
  return '<button type="button" class="sourceCard '+(current.suite===k?'selected':'')+'" data-act="catalogSuite:'+esc(k)+'" aria-pressed="'+(current.suite===k)+'">'+
    '<span>'+esc(names[k]||k)+'</span><strong>'+fmt(suites[k])+'</strong>'+
    (chinese?'<small>候选 '+fmt(suites[k]-review)+' · 待复核 '+fmt(review)+'</small>':'')+'</button>'
 }).join('')
 const review=facets.filter(f=>selected.includes(f.suite)).reduce((n,f)=>n+Number(f.review||0),0)
 const n=selected.reduce((v,k)=>v+suites[k],0)
 return banner+'<div class="catalogGrid'+(chinese?' cnCards':'')+'">'+cards+'</div>'+
  (chinese?'<p class="cnHint">中文候选 '+fmt(n-review)+' 题 · 待复核 '+fmt(review)+' 题。'+
  esc(notes[current.suite]||'初筛根据文字与任务要求。请结合录音复核口音、外语和背景声。')+'</p>':'')
}

export function chineseFilters(selector){
 return selector('scope','全部原题',{candidate:'中文候选',review:'待复核',sample:'固定八题'})+
  selector('recording','全部来源类型',{'真人':'真人','真人场景':'真人场景','合成':'合成','上游中文分区':'来源类型未标明'})+
  selector('mode','全部方式',{SINGLE:'单轮或整段',MULTI:'多轮',HOLD:'静默观察'})
}

export function materialTags(row){
 if(!row.cnNumber)return ''
 const flag=row.needsReview==='true'
 return '<p>'+chip(row.cnNumber)+' '+chip(flag?'待复核':'中文候选',flag?'amber':'green')+' '+esc(modes[row.mode]||row.mode)+
  (row.clipCount>1?' · '+row.clipCount+' 段':'')+'</p>'
}
export function sourceDetail(d){
 if(!d.cn)return ''
 const c=d.cn,w=d.rule.audio_window
 const time=seq=>seq.map(n=>Number(n).toFixed(2)+' 秒').join('、')
 return '<p>'+chip(c.number)+' '+esc(c.recording)+' · '+esc(d.family)+' · '+d.clips.length+' 段客户录音</p>'+
  (c.review?'<p class="warn">待复核 · '+esc(c.reason||'需听原声确认')+'</p>':'')+
  '<p class="hint">'+esc(notes[d.suite])+'</p>'+
  (w?'<p>整段原声 '+Number(w.duration_s).toFixed(2)+' 秒，续听 '+Number(w.tail_s)+' 秒 · '+esc(w.action)+
    (w.ends.length?' · 句末 '+time(w.ends):'')+(w.cue?' · 提示段 '+time(w.cue):'')+
    (w.holds.length?' · 停顿 '+w.holds.map(time).join(' / '):'')+'</p>':'')+
  (d.instruction?'<details><summary>给被测系统的指令</summary><p>'+esc(d.instruction)+'</p></details>':'')+
  '<details><summary>原始标注与参考材料 · 仅供本地复核</summary><pre>'+esc(JSON.stringify(c.reference,null,2))+'</pre></details>'
}
