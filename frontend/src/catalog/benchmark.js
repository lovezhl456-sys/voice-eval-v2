import {app,esc,icon,chip,button,link} from '../ui.js'
import {sources,languageName,fmt} from './benchmark-sources.js'
import {familyName} from './benchmark-groups.js'
import {chineseNames,chineseSuite,notes} from './chinese.js'

export const names={...chineseNames,eot:'EOT · 话轮结束',fdb:'Full-Duplex-Bench',audiomc:'Audio MultiChallenge',
 audiofc:'AudioFC',seatau:'SEATauBench',entity:'τ-Entity',tauvoice:'τ-Voice',hallufdb:'HalluFDB 中文'}
const external=(url,text)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="在新标签页查看来源">${esc(text)} <span aria-hidden="true">↗</span></a>`
const sourceOf=id=>Object.hasOwn(sources,id)?sources[id]:null
const language=s=>s.languages.size===1?languageName(s.languages.keys().next().value):s.languages.size+' 种语言'
const nameOf=id=>Object.hasOwn(names,id)?names[id]:id
function card(s,cn){
 const info=sourceOf(s.id)
 const state=s.audio===0?chip('仅文字或剧本','amber'):s.audio===s.total?chip('全部带原声','green'):chip('带原声 '+fmt(s.audio)+' 条','blue')
 const metrics=[esc(language(s)),s.groups.size+' 组']
 if(s.audio&&s.audio<s.total)metrics.push('需补录 '+fmt(s.total-s.audio)+' 条')
 else if(s.clips>s.total)metrics.push(fmt(s.clips)+' 段录音')
 return `<article class="sourceCard panel" data-suite="${esc(s.id)}">
  <div class="spread"><h2>${esc(nameOf(s.id))}</h2><strong>${fmt(s.total)} <small>条</small></strong></div>
  <p>${esc(info?.summary||'本地导入的基准，详见题目材料。')}</p>
  <div class="sourceMeta">${state}<span>${metrics.join(' · ')}</span></div>
  ${cn?'<small>候选 '+fmt(s.total-s.review)+' · 待复核 '+fmt(s.review)+'</small>':''}
  <div class="sourceFoot"><span>来源　${info?external(info.url,info.repo.split('/')[0]):'本地导入'}</span>
   <button class="text" type="button" data-act="catalogSuite:${esc(s.id)}" aria-label="查看${esc(nameOf(s.id))}题目">查看题目 ${icon('arrow',15)}</button></div>
 </article>`
}
function breakdown(label,map,field,format){
 if(!map.size)return ''
 return `<div class="benchmarkBreakdown"><b>${label}</b><div>${Array.from(map,([k,v])=>
  `<button type="button" title="${esc(k)} · 在整套中筛选" data-benchmark-pick="${field}" value="${esc(k)}">
    ${esc(format(k))} <b>${fmt(v)}</b></button>`).join('')}</div></div>`
}
function profile(s){
 const info=sourceOf(s.id)
 const revisions=Array.from(s.revisions,r=>info&&/^[a-f0-9]{40}$/.test(r)?
  external(info.url+'/tree/'+r,r.slice(0,10)):esc(r))
 const stats=[['本库题目',s.total],['带原声',s.audio],['文字或剧本',s.total-s.audio],['录音段数',s.clips]]
 return `<section class="panel pad benchmarkInfo" data-suite="${esc(s.id)}">
  <div class="spread"><h2>${esc(nameOf(s.id))}</h2>
   <div class="sourceOrigin">${info?'来源　'+external(info.url,info.host+' · '+info.repo):'本地导入'}
   ${revisions.length?'<span>本库版本　'+revisions.join('、')+'</span>':''}</div></div>
  <p>${esc(info?.summary)}${esc(info?.detail)}</p>
  <div class="sourceNumbers">${stats.map(([k,n])=>`<span>${k}<b>${fmt(n)}</b></span>`).join('')}</div>
  <details><summary>数据构成 · ${esc(language(s))} · ${s.groups.size} 个分组</summary>
   <p class="small">点击任一项，在整套题目中筛选。悬停可查看原始分组名。</p>
   ${breakdown('语种',s.languages,'lang',languageName)}
   ${breakdown('录音类型',s.recordings,'recording',k=>k==='上游中文分区'?'来源类型未标明':k)}
   ${breakdown('分组',s.groups,'family',familyName)}</details>
 </section>`
}
const sum=(suites,key)=>suites.reduce((n,s)=>n+s[key],0)
export function sourcePicker(index,current,cn){
 const suites=[...index.values()],five=suites.filter(s=>Object.hasOwn(chineseNames,s.id))
 const chosen=index.get(current.suite)
 const list=cn?five:suites
 const total=sum(list,'total'),audio=sum(list,'audio')
 const selected=chosen?[chosen]:list
 const review=sum(selected,'review')
 const header=`<div class="cnHead spread"><div class="buttons">
  ${link('bench','全部 '+suites.length+' 套 · '+fmt(sum(suites,'total')),'library',cn?'ghost':'selected')}
  ${five.length?link('bench/cn5','中文五套 · '+fmt(sum(five,'total')),'',cn?'selected':'ghost'):''}</div>
  <div class="buttons">${chosen?link(cn?'bench/cn5':'bench','返回基准列表','back'):button('catalogJump','直接选题','arrow','text')}
  ${app.sets.some(g=>g.id==='cn8')?button('use:cn8','中文五套 · 8 题','play','primary'):''}</div></div>`
 const grid=chosen?'':`<p class="sourceTotals">带原声 ${fmt(audio)} 条　·　文字或剧本 ${fmt(total-audio)} 条</p>
  <div class="catalogGrid">${list.map(s=>card(s,cn)).join('')}</div>`
 const hint=chineseSuite(current.suite)?`<p class="cnHint">中文候选 ${fmt(sum(selected,'total')-review)} 题 · 待复核 ${fmt(review)} 题。${esc(notes[current.suite]||'请结合录音复核口音、外语和背景声。')}</p>`:''
 return header+(chosen?profile(chosen):grid)+hint
}
