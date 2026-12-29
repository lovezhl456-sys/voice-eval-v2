import {esc,rows} from '../ui.js'
import {phase,actions} from './labels.js'
import {stats,notice,digest} from './ui.js'

export function planSummary(s,p,base=null){
 const rate=s.protocol==='QUEUE'?16000:24000
 const packets=p.actual.filter(v=>v.event.kind==='AUDIO')
 const diff=[]
 if(base){
  for(const [key,label] of Object.entries({protocol:'协议',rules:'规则',seed:'种子',frames:'输入帧数',cueMs:'客户标记',stop:'停止方式'})){
   if(base[key]!==s[key])diff.push(label+'从 '+base[key]+' 改为 '+s[key])
  }
  for(const [key,label] of [['events','事件'],['faults','异常']]){
   const changed=[]
   for(let i=0;i<Math.max(base[key].length,s[key].length);i++){
    if(JSON.stringify(base[key][i])!==JSON.stringify(s[key][i]))changed.push(i+1)
   }
   if(changed.length)diff.push(label+'第 '+changed.slice(0,8).join('、')+(changed.length>8?' 等':'')+' 项变化')
  }
 }
 return stats([['投递事件',p.actual.length,'原输入 '+p.original.length],['音频包',packets.length,rate+' Hz'],
  ['源样点',p.sourceSamples,'逐包换算'],['最长观测',p.maxFrames*20+' ms',s.stop==='REPLY'?'原接话停止规则':'固定观察窗'],
  ['固定种子',s.seed,'生成器 v'+s.generator]])+
  (base?notice(diff.join('，')||'与父修订的输入相同。'):'')+
  (p.loopRestrictions.length?notice('仅虚拟时钟可执行。'+p.loopRestrictions.join('。'),'warn'):'')+
  '<div class="mr-foot">输入 '+digest(p.inputHash)+' · 计划 '+digest(p.scheduleHash)+' · '+esc(s.rules)+' · 媒体帧 320 点 / 20 ms</div>'+
  p.changes.map(c=>'<p>'+esc(c)+'</p>').join('')
}
export function schedule(p,show=false){
 const table=list=>rows(['次序','帧 · 时间','帧内位置','事件','原包号','话轮 / 代次','源样点','幅值 / Hz'],list.map(({sequence,packet,event:e})=>
  `<tr><td>${sequence}</td><td>${e.frame} · ${e.frame*20} ms</td><td>${phase[e.phase]}</td><td>${actions[e.kind]}${e.fragment?' · 分片':''}${e.alias?' · 短名':''}</td>
  <td>${packet||'—'}</td><td>${e.turn} / ${e.generation||'未编号'}</td><td>${e.signal.length?e.signal.reduce((n,s)=>n+s.samples,0):'—'}</td>
  <td>${e.signal.slice(0,4).map(s=>s.level+' / '+s.hz).join('、')||'—'}${e.signal.length>4?'…':''}</td></tr>`).join(''),'mr-scroll')
 return '<details '+(show?'open':'')+'><summary>实际投递计划 · '+p.actual.length+' 项</summary>'+table(p.actual)+'</details>'+
  (p.changes.length?'<details><summary>异常注入前 · '+p.original.length+' 项</summary>'+table(p.original)+'</details>':'')
}
