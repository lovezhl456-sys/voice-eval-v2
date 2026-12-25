import {app,esc,link,button,chip,options,rows,millis,outcomes,modes,empty} from '../ui.js'
import {setDialog} from '../library.js'
import {retrySelected} from '../analysis/findings.js'

const kinds={'':'全部题次',issue:'所有异常',首次退步:'首次退步',持续失败:'持续失败',已修复:'已修复',修复后复发:'修复后复发',
  缺测:'缺测',待核:'待核',执行失败:'执行失败',manual:'听评异常',severe:'严重错误',base:'相对参照退步'}
const faults=['首次退步','持续失败','修复后复发','未达标','执行失败']
const tone=(v,legacy)=>faults.includes(v.state)||v.severe?'red':
 v.review||v.state==='待核'?'amber':v.state==='缺测'?'':legacy?'blue':'green'
const qualifies=(c,filter)=>!filter||filter===c.state||filter==='issue'&&
 (faults.includes(c.state)||c.review||c.severe||c.change==='退步')||
 filter==='manual'&&c.review||filter==='severe'&&c.severe||filter==='base'&&c.change==='退步'
const legacyName=state=>({达标:'命中',未达标:'未命中',保持达标:'保持命中'})[state]||state
const titleOf=(r,map)=>{
 const no=map.get(r.cells[0].sample)
 return (no?'原题 '+no+' · ':'')+r.title
}
const nums=()=>new Map(app.samples.map(s=>[s.id,s.originalNo]))
function cell(v,legacy,i,n){
 const text=(legacy?legacyName(v.state):v.state)
 const flags=[v.review?'听评待核':'',v.severe?'严重错误':'',v.change==='退步'?'相对参照退步':'',v.reused?'复用':''].filter(Boolean)
 const hint=[text,legacy?'历史文字证据':outcomes[v.verdict],...flags,v.hit==null?'无可判文字':v.hit?'文字命中':'文字未命中',...v.waits.map(millis)].filter(Boolean).join(' · ')
 const tag=chip(text,tone(v,legacy))
 const label=!legacy&&app.admin&&v.id&&!v.reused&&v.verdict&&v.verdict!=='ERROR'&&qualifies(v,'issue')&&
     app.samples.some(s=>s.id===v.sample&&s.source==='USER')?link('labels/from/'+v.id,'标注复测',null,'text'):''
 const details=v.id?`<a data-row-key="tr-${i}-${n}" aria-label="第 ${i+1} 个题次，第 ${n+1} 条记录，${esc(hint)}，复听" title="${esc(hint)}" href="#${legacy?'detail':'calls'}/${esc(v.id)}">${tag}</a>`:tag
 return `<td>${details}<small>${esc(flags.join(' · '))}</small>${label}</td>`
}
export function matrix(seg,v,legacy){
 const current=seg.points[v.at].point
 return `<section id="trendMatrix" class="panel"><div class="pad"><div class="spread"><h2>逐题变化</h2>
 <span id="trRowCount"></span></div>
 <p>${legacy?'按归档文字命中观察，不用于验收。':'按相邻可判记录判断。缺测、待核和执行失败会中断连续判断。'} 点击带下划线的标记复听。</p>
 <div class="buttons"><select id="trColumn" aria-label="检查记录">${options(Object.fromEntries(seg.points.map(({point:p},i)=>[String(i),String(i+1).padStart(2,'0')+' · '+p.system])),String(v.at))}</select>
 <select id="trFilter" aria-label="异常类型">${options(Object.fromEntries(Object.entries(kinds).filter(([k])=>!legacy||!['severe','manual'].includes(k))),v.filter)}</select>
 <input id="trSearch" type="search" aria-label="筛选题目" placeholder="题名、原题号或题组" value="${esc(v.needle)}">
 ${button('trendClear','清空筛选',null,'text')}</div>
 ${legacy?'':`<div class="buttons trActions"><span id="trPicked"></span>${button('trendCheck','选中全部匹配项')+button('trendNone','取消选择',null,'text')+
 button('trendSet','保存为回归集','sets')+button('trendRetry','只复测所选题次','repeat','primary')}</div>`}
 <p class="small">当前记录 · ${esc(current.system)} · 第 ${v.at+1} 列。筛选与勾选仅针对这一列。</p></div>
 <div id="trRows"></div></section>`
}
export function matched(seg,v){
 const needle=v.needle.trim().toLowerCase(),map=nums()
 return seg.rows.map((r,i)=>({r,i,title:titleOf(r,map)})).filter(({r,title})=>qualifies(r.cells[v.at],v.filter)&&
  (!needle||(title+' '+r.suite+' '+(modes[r.mode]||r.mode)).toLowerCase().includes(needle)))
}
export function matrixRows(seg,v,legacy){
 const list=matched(seg,v)
 const pages=Math.max(1,Math.ceil(list.length/40))
 v.page=Math.max(0,Math.min(v.page,pages-1))
 document.querySelector('#trRowCount').textContent=list.length+' / '+seg.rows.length+' 个题次'
 if(!list.length)return empty('没有匹配的题次','可调整当前记录或异常类型。',button('trendClear','查看全部题次'))
 const header=['题目与遍次',...seg.points.map(({point:p},i)=>String(i+1).padStart(2,'0')+' · '+p.system)]
 const grid=rows(header,list.slice(v.page*40,v.page*40+40).map(({r,i,title})=>`<tr><th scope="row">
 <div class="trTitle">${legacy?'':`<input type="checkbox" aria-label="选择第 ${i+1} 个题次" data-row="${i}" ${v.checked.includes(i)?'checked':''}>`}
 <span>${esc(title)}<small>${esc(r.suite)} · ${esc(modes[r.mode]||r.mode)} · 第 ${r.round} 遍</small></span></div></th>
 ${r.cells.map((c,n)=>cell(c,legacy,i,n)).join('')}</tr>`).join(''),'trMatrix')
 const pager=pages>1?`<div class="panelHead"><span>第 ${v.page+1} / ${pages} 页</span><div class="buttons">${v.page?button('trPage:-1','上一页'):''}
 ${v.page<pages-1?button('trPage:1','下一页'):''}</div></div>`:''
 return `<div style="--selected:${v.at+2}">${grid}</div>${pager}`
}
export function selected(seg,v){
 if(!v.checked.length)throw new Error('请先勾选题次')
 return v.checked.map(i=>seg.rows[i]).filter(Boolean)
}
export function saveSelection(seg,v){
 const ids=selected(seg,v).map(r=>r.cells[v.at].sample)
 if(ids.some(id=>!id||!app.samples.some(s=>s.id===id)))throw new Error('部分原始录音不可用，请先核对用例库')
 setDialog(ids,'','趋势异常复测')
}
export function followup(seg,v,fresh){
 const {line,system}=seg.points[v.at].point
 return retrySelected({index:v.at,line,system},selected(seg,v).map(r=>({...r,calls:r.cells})),fresh)
}
