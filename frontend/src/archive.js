import {chineseNames} from './catalog/chinese.js'
import {app,$,main,esc,title,link,empty,button,api,chip,rows,player,options,actions,go} from './ui.js'

const ms=v=>Number.isFinite(v)?Math.round(v*1000)+' ms':'—'
const status=s=>({completed:'已完成',failed:'失败',partial:'部分失败',cancelled:'停止',running:'导出时执行中',interrupted:'中断'}[s]||s||'—')
const show=v=>v===true?'命中':v===false?'未命中':'未判分'
const heading=s=>'<h2 class="gap">'+esc(s)+'</h2>'
const panel=html=>'<section class="panel pad">'+html+'</section>'
const family={fish:'Fish 提前起草',fish_end:'Fish 定稿',native:'AmphionLive',amphion:'ATD 并行',gated:'ATD 门控','ext-mjsip-atd':'中控 · 预调用','ext-mjsip-atd-final':'中控 · 定稿'}
const takeLink=(id,text='复听')=>id?link('detail/'+id,text,'ear','text'):'—'
let data=[],scope='',query='',page=0
function index(){
 const filtered=data.filter(x=>(!scope||x.category===scope)&&x.title.toLowerCase().includes(query.toLowerCase()))
 const count=filtered.length
 const top=page*60
 $('#archive-list').innerHTML='<div class="panelHead"><span>'+count+' 条记录</span><div class="buttons">'+
 (count?'第 '+(page+1)+' / '+Math.ceil(count/60)+' 页':'')+
 (page>0?button('archivePage:prev','上一页','back'):'')+
 (top+60<count?button('archivePage:next','下一页','arrow'):'')+'</div></div>'+
 (count?rows(['记录','类别','记录日期',''],filtered.slice(top,top+60).map(x=>
 '<tr><td class="name">'+esc(x.title)+'</td><td>'+chip(x.category)+'</td><td>'+esc(x.recorded?.slice(0,10))+'</td><td>'+link(x.route,'查看','arrow','text')+'</td></tr>').join(''),'listScroll'):
 empty('无匹配记录','换一个词，或清空筛选。',button('archiveAll','清空筛选')))
}
actions.archivePage=k=>{page+=k==='prev'?-1:1;index()}
actions.archiveAll=()=>{scope='';query='';page=0;$('#archive-kind').value='';$('#archive-query').value='';index()}
async function catalog(rev,kind){
 if(!data.length)data=await api('archive')
 if(rev!==app.revision)return
 if(kind && kind!==scope){scope=kind;page=0;query=''}
 const kinds={'':'所有记录'}
 for(const item of data)kinds[item.category]=item.category
 main.innerHTML=title('历史报告','保留 V8 的批次、通话与评分口径，所有记录只读。')+
 '<div class="buttons gap"><input id="archive-query" type="search" placeholder="搜索历史标题" aria-label="搜索历史标题" value="'+esc(query)+'"><select id="archive-kind" aria-label="记录类别">'+options(kinds,scope)+'</select></div><section class="panel" id="archive-list"></section>'
 $('#archive-kind').onchange=e=>{scope=e.target.value;page=0;index()}
 $('#archive-query').oninput=e=>{query=e.target.value;page=0;index()}
 index()
}

function assessment(review){
 if(review?.kind!=='chinese')return ''
 const yes=review.result==='ok',different=review.result==='different'
 return chip(yes?'复核符合':different?'复核有差异':'待复核',yes?'green':different?'amber':'')
}
function originalChecks(d){
 const review=d.archiveReview, a=d.bench_metrics?.acoustic
 if(!review&&!a)return ''
 const timing=a?'<p>观察'+(a.complete?'完整':'未完成')+' · '+(a.waits.length?'各次首声等待 '+a.waits.map(ms).join(' / '):'未设置回答时点')+
   (a.overlap==null?'':a.overlap?' · 提示后原答尾音 '+ms(a.tail):' · 没有实播重叠')+'</p>':''
 return panel(heading('原声观察与复核')+timing+(review?'<p>'+assessment(review)+' '+esc(review.rule)+'</p><p>'+esc(review.note)+'</p>':''))
}
function originalNotes(d){
 if(!d.groups?.some(g=>g.cn_number)||!d.findings?.length)return ''
 return panel(heading('原批次复核')+d.findings.map(note=>'<div class="gap"><strong>'+esc(note.title)+'</strong><p>'+esc(note.body)+'</p><div class="buttons">'+
   note.examples.map(x=>takeLink(x.id,x.label)).join('')+'</div></div>').join(''))
}
function detail(d){
 return panel('<div class="spread"><h2>'+esc(family[d.engine]||d.engine)+' · '+esc(status(d.status))+'</h2>'+chip((d.duration||0).toFixed(1)+' s')+'</div><p>'+esc((d.flags||[]).join(' · ')||d.error||'')+'</p>')+
 originalChecks(d)+
 (d.turns?.length?panel(heading('原话轮判分')+rows(['话轮','首声等待','回答','判定'],d.turns.map(t=>'<tr><td>'+esc(t.turn)+'</td><td>'+ms(t.voice_wait_s)+'</td><td>'+esc(t.text)+'</td><td>'+show(t.content_match)+'</td></tr>').join(''))):'')+
 panel(heading('原始录音')+(d.audio||[]).map((c,i)=>'<div class="archive-audio"><b>'+(c.side==='user'?'客户':'助手')+' · '+(i+1)+'</b><span>'+ms(c.at)+' – '+ms(c.to)+'</span>'+player(c.hash,'原始录音 '+(i+1))+'</div>').join(''))
}
function benchmark(d,section){
 const summary=d.sections?.[section]||d.sections?.overall||d.summary
 const s=summary?.scores||{}
 const groups=(d.groups||[]).filter(g=>!d.sections?.[section]||section==='overall'||g.suite===section)
 const nav=d.sections?'<div class="buttons gap">'+Object.keys(d.sections).map(k=>link('benchmark/'+d.id+'/'+k,k==='overall'?'全部':chineseNames[k]||k)).join('')+'</div>':''
 return nav+panel(heading('历史计分 · '+summary.n+' 组，完整配对 '+summary.paired+' 组')+
 rows(['配置','完成 / 计划','内容命中 / 可判','首声 P95','时延轮数','抢答','失败'],Object.entries(s).map(([key,v])=>
 '<tr><td>'+esc(family[key]||key)+'</td><td>'+v.complete+' / '+v.planned+'</td><td>'+v.matched+' / '+v.checked+'</td><td>'+ms(v.p95)+'</td><td>'+v.waits+'</td><td>'+v.early+'</td><td>'+v.failed+'</td></tr>').join('')))+
 (!section||section==='overall'?originalNotes(d):'')+
 panel(heading('逐题复听')+rows(['题目','配置','时延','内容','原声'],groups.flatMap(g=>Object.entries(g.arms).map(([key,t])=>
 '<tr><td class="name">'+(g.cn_number?chip(g.cn_number):g.number?chip('#'+g.number):'')+esc(g.title)+'</td><td>'+esc(family[key]||key)+'</td><td>'+esc((t.waits||[]).map(ms).join(' / '))+'</td><td>'+show(t.match)+(t.review?.kind==='chinese'?'<p>'+assessment(t.review)+'</p>':'')+'</td><td>'+takeLink(t.id)+'</td></tr>')).join(''),'listScroll'))
}
function comparison(d,parts){
 const sel=parts[3]==='extra'?Number(parts[4]||'1'):0
 const scope=d.scopes?.[parts[4]]||d.scopes.overall
 const {before,after,turns}=scope.total
 const notes=d.notes||[]
 const note=notes[sel-1]
 const text=note?panel(heading(note.title)+'<p>'+esc(note.body)+'</p>'+(!note.table?.length?'':rows(note.table[0],note.table.slice(1).map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')))+
 (note.links||[]).map(l=>/^(detail|benchmark|tasks|systems|changes)\//.test(l.path)?link(l.path,l.label||'复听'):'').join('')):''
 return (notes.length?'<div class="buttons gap">'+notes.map((n,i)=>link('changes/'+d.before.id+'/'+d.after.id+'/extra/'+(i+1),n.shortcut||'补充实验 '+(i+1))).join('')+'</div>':'')+
 text+panel(heading(scope.title+' · '+d.matched+' 项配对')+
 '<p>共同有效话轮 '+turns+' 轮。失败和未配对的记录按原批次保留。</p>'+
 rows(['版本','完成','有效回应','文字命中','首声 P95','抢答','执行失败'],[before,after].map((v,i)=>
 '<tr><td>'+(i?'候选版本':'原版本')+'</td><td>'+v.completed+'</td><td>'+v.effective+'</td><td>'+v.hit+' / '+v.rules+'</td><td>'+ms(v.p95)+'</td><td>'+v.early+'</td><td>'+v.failed+'</td></tr>').join('')))+
 panel(heading('逐题配对')+rows(['原题','题目','配置','原版','候选'],d.rows.map(r=>
 '<tr><td>'+esc(r.number)+'</td><td class="name">'+esc(r.title)+'</td><td>'+esc(family[r.engine]||r.engine)+'</td><td>'+takeLink(r.before.id,show(r.before.match))+'</td><td>'+takeLink(r.after.id,show(r.after.match))+'</td></tr>').join(''),'listScroll'))
}
function render(item,parts){
 const d=item.data
 switch(item.category){
  case '通话':return detail(d)
  case '版本对比':return comparison(d,parts)
  case '分项报告':case '多路同题':return benchmark(d,parts[2])
  case '批次':case '对练':return panel(heading('共 '+d.results.length+' 条记录 · '+status(d.status))+
   (d.benchmark?link('benchmark/'+d.id,'查看分项报告','arrow'):'')+
   rows(['序号','模型或策略','状态','录音'],d.results.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.engine||r.model)+'</td><td>'+esc(status(r.status))+'</td><td>'+takeLink(r.call||r.id)+'</td></tr>').join(''),'listScroll'))
  case '录音评审':return panel(heading('原结论 · '+(d.verdict||status(d.status)))+'<p>得分 '+esc(d.score??'未判分')+'</p>'+takeLink(d.call))
  case '验收快照':return panel(heading('保留验收快照')+'<p>计划 '+d.comparison.stats.total+' 组 · 配对 '+d.comparison.stats.paired+' 组 · 未解决 '+d.comparison.stats.unresolved+' 组</p>')
  default:return ''
 }
}
export async function archive(path,rev){
 const parts=path.split('/'),kind=parts[0]
 if(['overview','cases','models'].includes(kind)){go({overview:'home',cases:'library',models:'targets'}[kind]);return}
 if(!app.archives){main.innerHTML=empty('旧记录尚未导入','新建评测和用例库可以独立使用。',link('home','回到工作台'));return}
 if(!parts[1]||kind==='archive'||kind==='bench')return catalog(rev,{systems:'多路同题',calls:'通话',tasks:'批次',changes:'版本对比',bench:'分项报告'}[kind])
 const key=(kind==='listen'?'detail/'+parts[1]:parts.slice(0,['changes','regression'].includes(kind)?3:2).join('/'))
 const item=await api('archive/entry?path='+encodeURIComponent(key))
 if(rev!==app.revision)return
 main.innerHTML=title(item.title,'V8 · '+item.category+' · '+(item.recorded||'').slice(0,10)+' · 只读',link('archive','历史报告','back')+(item.category==='通话'?link('hear/'+encodeURIComponent(item.route),'按原声复判','ear'):item.category==='分项报告'?link('compare/'+encodeURIComponent(item.route),'跨批比较','jobs'):''))+
 render(item,parts)+'<details class="panel pad"><summary>完整历史记录与统计字段</summary><pre id="snapshot"></pre></details>'
 $('#snapshot').parentNode.ontoggle=e=>{if(e.target.open)$('#snapshot').textContent=JSON.stringify(item.data,null,2)}
}
