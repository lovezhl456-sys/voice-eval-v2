import {esc,chip,link,button,app,options,millis,routes} from '../ui.js'
import {labelScopes,ruleNote} from '../shared/label-rules.js'

export const plansPath='regression-plans',runsPath='regression-runs'
export const planName={DRAFT:'草稿',ACTIVE:'已启用',PAUSED:'已暂停',ENDED:'已结束'}
export const runName={RUNNING:'已提交',WAITING:'待确认',BLOCKED:'受阻',CANCELLED:'已取消',SKIPPED:'已跳过',FINISHED:'已出报告',REPORT_ERROR:'报告待重算'}
export const origin={TIMER:'定时',MANUAL:'手动',VERSION:'新版本'}
export const frequency={MANUAL:'按需运行',DAILY:'每天',WEEKLY:'每周'}
export const days={1:'周一',2:'周二',3:'周三',4:'周四',5:'周五',6:'周六',7:'周日'}
export const money=v=>v==null?'未上报':'$'+Number(v).toFixed(6).replace(/0{1,4}$/,'')
export const stamp=(value,zone=undefined)=>value?new Date(Number(value)).toLocaleString('zh-CN',{timeZone:zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—'
export const color=s=>['发现退步','执行异常','受阻','触发阻断','不通过','报告待重算'].includes(s)?'red':
 ['已启用','达到设定门槛','时序通过','未发现新增退步'].includes(s)?'green':
 ['已暂停','待确认','待复听','待验证','证据不足','待指定基线'].includes(s)?'amber':'blue'
export const badge=s=>chip(s,color(s))
export const cycle=s=>frequency[s.frequency]+(s.frequency==='MANUAL'?'':' '+(s.frequency==='WEEKLY'?days[s.weekday]+' ':'')+(s.time||s.atTime)+' · '+s.zone)
export const regTabs=selected=>'<div class="regTabs" aria-label="评测任务视图">'+
 [['jobs','全部任务'],['regression','回归计划'],['regression/history','运行记录']].map(([path,name])=>link(path,name,null,path===selected?'selected':'ghost')).join('')+'</div>'
export const createLink=()=>!app.regressionEnabled?'':app.admin?link('regression/new','创建回归计划','add','primary'):button('unlock','管理授权','gear')
export const gateFields={
 minInputs:['最少独立输入',20],passPct:['最低达标率 %',80],regressions:['最多新增退步',0],failurePct:['失败上限 %',5],
 unknownPct:['待核上限 %',0],latencyDeltaMs:['P95 增量上限 ms',300],minHearing:['最少复听通数',''],maxCost:['实报费用上限 USD','']
}
export function gateEditor(g={}){
 return `<div class="grid">
 <label>验收范围<select name="assessment">${options({CONTENT:'内容与时序',TIMING:'仅测时序'},g.assessment||'CONTENT')}</select></label>
 <label>听评规则<select name="hearingPolicy">${options({STRICT:'人工否决阻断，分歧待核',COVERAGE:'仅检查覆盖及严重错误'},g.hearingPolicy||'STRICT')}</select></label></div>
 <details><summary>验收门槛</summary><div class="regFields">${Object.entries(gateFields).map(([key,[label,v]])=>`<label>${label}
 <input type="number" name="${key}" value="${g[key]??v}" ${v!==''?'required':''} min="${key==='minInputs'?1:0}" ${key.endsWith('Pct')?'max="100"':''} step="${key.endsWith('Pct')||key==='maxCost'?'any':1}" placeholder="未设置"></label>`).join('')}</div></details>`
}
export function planFacts(d,dates=[]){
 const s=d.settings,b=s.baseline
 return `<div class="regFacts"><p><b>${s.samples.length} 题 · ${s.repeats} 遍 · ${routes[s.mode]}</b></p>
 <p>${b?'基线 A · '+esc(d.baselineName)+'（原 '+esc(b.slot)+' 版'+(s.rerun?'，每轮重跑':'，引用历史')+'）':'首次仅采集基线'}</p>
 ${d.versions.map((name,i)=>'<p>'+String.fromCharCode((b?66:65)+i)+' · '+esc(name)+'</p>').join('')}
 <div class="sumline"><span>新增执行</span><strong>${d.total} 通</strong></div>
 <p>引用 ${d.referenced} 个基线题次 · 预留 ${money(d.estimate)}</p>
 <p>${s.gate.assessment==='TIMING'?'仅测时序':labelScopes(s.samples).onlyText?'原话识别':'内容与时序'} · 最少 ${s.gate.minInputs} 个独立输入</p>
 ${ruleNote(d.rules,s.samples)}
 ${s.samples.length<20?'<p class="regWarn">小样用于回归检查，不能替代正式验收。</p>':''}
 <p>${esc(cycle(s.calendar))}</p>
 ${dates.length?'<p class="small">接下来 '+dates.map(v=>stamp(v,s.calendar.zone)).join('、')+'</p>':''}
 ${d.disclosure.map(t=>'<p class="regWarn">'+esc(t)+'</p>').join('')}
 </div>`
}
export const tasksLink=id=>link('regression/run/'+id,'查看轮次','arrow','text')
export const reportsUrl=(run,version,index)=>'compare/run-'+run+'-'+version+'-'+index
export const countRate=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—'
