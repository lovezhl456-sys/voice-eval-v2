import {app,main,$,title,esc,api,empty,rows,chip,link,button,busy,modal,dialog,toast,date,go} from '../ui.js'
import {root} from './forms.js'
import {subjects} from './choice.js'
import {reviewDetail} from './disputes.js'
import {policyBoard} from './policy.js'

export function tabs(active){
 return `<nav class="qNav" aria-label="质检任务">${link('labels','录音与标注',null,'ghost')}
  ${link('labels/quality','抽审与裁决',null,active==='audit'?'selected':'ghost')}
  ${link('labels/policies','试算与自动采纳',null,active==='policies'?'selected':'ghost')}</nav>`
}
export const kinds={MANUAL:'人工抽审',CALIBRATION:'留出校准',SPOT:'采纳抽检'}
export function summary(list){
 return `<div class="qMetrics">${list.map(([k,n,m])=>`<section><div>${esc(k)}</div><strong>${esc(n)}</strong><small>${esc(m)}</small></section>`).join('')}</div>`
}
export async function qualityCenter(id,sub,rev){
 if(id==='policies')return policyBoard(rev,tabs('policies'),summary)
 if(id==='audit'&&sub)return reviewDetail(sub,rev,tabs('audit'),kinds)
 const data=await api(root+'rounds')
 if(rev!==app.revision)return
 const sum=f=>data.reduce((sum,x)=>sum+Number(x[f]||0),0)
 main.innerHTML=title('标注质检','两人分开听，意见齐全后再看差异。核对结论不会直接覆盖录音标注。',
   link('labels','去选录音','add','primary')+button('refreshReviews','刷新','repeat'))+
  tabs('audit')+summary([['已抽样',sum('total'),data.length+' 个任务'],['已完成判断',sum('done'),'双人一致或第三人裁决'],
   ['需裁决',sum('disputes'),'含初判改变'],['需人工复查',sum('unsure'),'裁决后仍不确定']])+
  (data.length?`<section class="panel"><div class="panelHead"><h2>抽审任务</h2><span class="small">只统计已提交的判断</span></div>
   ${rows(['任务与来源','内容','甲席 / 乙席','已确认','需裁决',''],data.map(r=>`<tr><td class="qName"><b>${esc(r.title)}</b><p>${kinds[r.kind]} · ${date(r.created)}</p></td>
   <td>${subjects[r.subject]}</td><td>${r.aDone} / ${r.bDone}<p>各 ${r.total} 份</p></td>
   <td>${r.done} / ${r.total}</td><td>${r.disputes?chip(r.disputes+' 项','amber'):'—'}</td>
   <td>${link('labels/audit/'+r.id,'查看任务','arrow','text')}</td></tr>`).join(''),'labTable')}</section>`:
   empty('从一批录音开始','在标注库勾选录音，点「发起抽审」。可以随机抽取低风险片段，或在没有标记的区间里查漏。',link('labels','选择录音','add','primary')))+
  `<section class="qSteps"><div><b>01　选录音</b><p>每组随机抽一个位置。没有预标结果也能抽查原声空白。</p></div>
  <div><b>02　分开听</b><p>甲乙各用一个独立入口，初判看不到分数、另一席意见或后文。</p></div>
  <div><b>03　处理分歧</b><p>第三人复听并写明依据，确认后可把修订意见带回标注表单。</p></div></section>`
 $('[data-act="refreshReviews"]').onclick=()=>go('labels/quality')
}
