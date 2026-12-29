import {audioLink} from '../playout/report.js'
import {button,chip,empty,esc,link,rows,state} from '../../ui.js'
import {changeReason,deskRoute,sourceLabel} from '../insights/panel.js'
import {changes,labels,outcome,change,side,fmt} from './format.js'

function question(row,repeated){
 const {d,title,originalNo,round}=row
 const number=originalNo?chip('#'+originalNo):''
 const attempt=repeated?'<small>第 '+round+' 遍</small>':''
 if(!d?.number)return number+esc(title)+attempt
 const topic='<b>'+d.number+' · '+esc(d.topic||title)+'</b>'
 return number+topic+(d.topic?'<small>'+esc(title)+'</small>':'')+attempt
}

function behavior(row,item){
 if(!item||(!item.reason&&item.change===changes[row.change]))return ''
 if(item.reason==='无可判回答')return row.d?.b?'':'<small>原规则无文字判据</small>'
 return '<small>'+esc(item.reason||'行为'+item.change)+'</small>'
}

function results(report,row,recognition,source){
 if(!report.paired)return '<td>'+outcome(row.a)+audioLink(report,row.a)+'</td><td>'+fmt(row.a,recognition)+'</td>'
 const cell=key=>'<td>'+outcome(row[key])+'<small>'+fmt(row[key],recognition)+'</small>'+sourceLabel(row.d,key)+audioLink(report,row[key])+'</td>'
 const original=report.scopeAnalysis?.columns[1]?.items[row.i]
 const delta=row.d?.fixed?chip('时序修复','green'):change(row.change)
 return cell('a')+cell('b')+'<td>'+delta+changeReason(row.d,source)+behavior(row,original)+'</td>'
}

function tools(report,row,take){
 const listen=take?.result||row.a?.result?button('listen:'+row.i,'复听','ear','text'):state(take?.status)
 const answer=row.d?.a||row.d?.b?link(deskRoute(report,row),'核对回答',null,'text'):''
 const trace=take?.result&&report.scope==='FIXED'?link('trace/'+take.id,'时间轴',null,'text traceJump'):''
 return listen+answer+trace
}

export function detailTable(report,list,{recognition,textOnly,source}){
 if(!list.length)return empty('没有符合条件的记录','换一个筛选条件试试。',button('filter:all','查看全部'))
 const metric=textOnly?'编辑距离 / 参考字数':recognition.size?'首声 / 识别差异':'首声等待'
 const columns=report.paired?['版本 A','版本 '+report.candidate,'变化']:['结果',metric]
 const body=list.map(row=>{
  const take=side(row)
  return `<tr data-row="${row.i}" data-row-key="${esc(JSON.stringify([row.sample,row.round,row.a?.id,row.b?.id]))}">
   <td class="name">${question(row,report.plan.repeats>1)}</td>
   ${results(report,row,recognition,source)}
   <td>${esc(labels[take?.review?.verdict]||'—')}</td><td>${tools(report,row,take)}</td>
  </tr>`
 }).join('')
 return rows(['题目',...columns,'复听意见',''],body,'listScroll')
}
