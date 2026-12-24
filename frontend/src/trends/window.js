import {esc,button,chip,options,routes,state} from '../ui.js'

export const key=line=>JSON.stringify([line.job,line.slot])
export const day=value=>{
 const d=new Date(value)
 return Number.isNaN(+d)?'':d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
}
export const stamp=value=>day(value)?day(value).slice(5)+' '+new Date(value).toTimeString().slice(0,5):'时间未记录'
export const label=p=>p.system+' · '+stamp(p.date)
const rules=p=>p.scope==='V8'?'旧版记录':p.gate.assessment==='TIMING'?'仅时序':'内容与时序'
const mode=p=>p.scope==='V8'?'归档':(routes[p.mode]||p.mode)+' · '+p.route.slice(0,6)
export const candidates=(items,scope,plan='')=>items.filter(p=>p.scope===scope&&(!plan||p.plan===plan)&&!p.partial&&!p.baseline)
const newest=list=>[...list].sort((a,b)=>new Date(a.date)-new Date(b.date))
const groups=list=>{
 const map=new Map()
 for(const p of list){
  if(!map.has(p.groupKey))map.set(p.groupKey,[])
  map.get(p.groupKey).push(p)
 }
 return [...map.values()].sort((a,b)=>b.length*b[0].count-a.length*a[0].count)
}
export function subset(items,w,all=false){
 return newest(items.filter(p=>p.scope===w.scope&&(!w.plan||p.plan===w.plan)&&
  (!w.from||day(p.date)>=w.from)&&(!w.to||day(p.date)<=w.to)&&(!w.route||p.route===w.route)&&
  (!w.assess||w.assess===p.gate.assessment)&&(!w.target||w.target===p.target)&&
  (!w.group||p.groupKey===w.group)&&(all||!p.baseline&&!p.partial)))
}
export const defaults=(items,scope='',plan='',job='')=>{
 const [batch,slot]=job.split('~')
 const found=items.find(p=>p.line.job===batch&&p.line.slot===slot)||items.find(p=>p.line.job===batch&&!p.baseline)
 scope=scope||found?.scope||(candidates(items,'FIXED').length||plan||!items.length?'FIXED':'V8')
 plan=plan||found?.plan||''
 const list=newest(candidates(items,scope,plan))
 const p=found||(!plan&&scope==='V8'?groups(list)[0]?.[0]:list.at(-1))
 const w={scope,plan,group:p?.partial?'':p?.groupKey||'',from:'',to:'',route:'',assess:'',target:'',
    suite:'',axis:'TIME',commonOnly:false,baseline:null,lines:[],limit:'10'}
 w.lines=subset(items,w).slice(-10).map(x=>x.line)
 if(found&&!w.lines.some(line=>key(line)===key(found.line))){
  const actual=found.partial?items.find(t=>t.line.job===found.parent&&!t.baseline):found
  w.lines=actual?[actual.line]:[found.line]
  w.group=actual?.groupKey||''
 }
 if(found&&!found.partial)w.focus=found.line
 return w
}
export function request(w){
 const {lines,axis,baseline,commonOnly,suite}=w
 return {lines,axis,baseline,commonOnly,suite}
}
export function compatibleSeries(items,query){
 const points=query.lines.map(l=>items.find(p=>key(p.line)===key(l)))
 if(!points.length||points.some(p=>!p))throw new Error('部分记录已不可用，请重新选择')
 const first=points[0]
 const shared=prop=>points.every(p=>p[prop]===first[prop])?first[prop]:''
 return {...defaults(items,first.scope),plan:shared('plan'),group:shared('groupKey'),...query,limit:''}
}
const select=(id,text,obj,value)=>`<label>${text}<select id="tw${id}" name="${id}">${options(obj,value)}</select></label>`
const dateField=(id,text,value)=>`<label>${text}<input type="date" name="${id}" value="${esc(value)}"></label>`
const choices=(list,name,code,read)=>Object.fromEntries([['',name],...list.map(p=>[p[code],read(p)])])
export function filters(data,w,open){
 const {items,series}=data
 const list=newest(items.filter(p=>p.scope===w.scope&&(!w.plan||w.plan===p.plan)))
 const archive=w.scope==='V8'
 const sets=groups(list.filter(p=>!p.partial&&!p.baseline))
 const setOptions={'':'全部题集 · 分段显示'}
 for(const group of sets){
  const p=group[0]
  setOptions[p.groupKey]=`${p.count} 题次 · ${group.length} 条 · ${archive?stamp(group.at(-1).date):rules(p)+' · '+p.groupKey.slice(0,4)}`
 }
 const reference=choices(list.filter(p=>!p.partial).map(p=>({...p,key:key(p.line)})),'计划基线或分段首条','key',label)
 if(w.baseline&&!(key(w.baseline) in reference)){
  const p=items.find(x=>key(x.line)===key(w.baseline))
  if(p)reference[key(p.line)]=label(p)
 }
 const source=select('scope','数据来源',{FIXED:'V9 固定评测',V8:'V8 历史观察'},w.scope)
 const plans=choices(newest(items.filter(p=>p.plan)),'全部固定批次','plan',p=>p.planName)
 if(w.plan&&!(w.plan in plans))plans[w.plan]='本计划 · 尚无记录'
 const tl=select('limit','观察窗口',{'10':'最近 10 条','20':'最近 20 条','50':'最近 50 条','100':'最近 100 条','':'自选记录'},w.limit)
 return `<section class="panel pad windowPanel"><div class="trendFields">
  ${source}${archive?'':select('plan','回归计划',plans,w.plan)}
  ${select('group','题次与规则',setOptions,w.group)}${tl}
  <label>横轴<select name="axis" id="twaxis" ${archive?'disabled':''}>${options({TIME:archive?'按记录时间':'按运行时间',VERSION:'按版本顺序'},w.axis)}</select></label>
  </div><div class="spread"><div class="buttons">
  ${button('trendPick','选择记录与顺序 · '+w.lines.length,'sets')}
  ${button('trendMore',open?'收起筛选':'更多筛选',null,'ghost')}
  ${series.length?`<select aria-label="打开已存系列" id="trendSaved">${options(Object.fromEntries([['','打开已存系列'],...series.map(s=>[s.id,s.title])]),'')}</select>`:''}
  </div><div class="buttons">${!archive?button('trendSave','保存系列',null,'text'):''}${button('trendReset','重置',null,'text')}</div></div>
  <div id="trendExtended" ${open?'':'hidden'}><div class="trendFields extended">
  ${dateField('from','开始日期',w.from)}${dateField('to','结束日期',w.to)}
  ${!archive?select('route','线路',choices(list,'全部线路','route',mode),w.route)+select('assess','验收口径',{'':'全部口径',TIMING:'仅时序',CONTENT:'内容与时序'},w.assess):''}
  ${select('target',archive?'配置':'被测版本',choices(list,archive?'全部配置':'全部版本','target',label),w.target)}
  ${select('baseline','固定参照',reference,w.baseline?key(w.baseline):'')}
  </div><label class="inline"><input name="commonOnly" type="checkbox" ${w.commonOnly?'checked':''}>跨题集只看共同题次（探索性分析）</label></div>
  <p class="small">${archive?'每个点代表当时的一条配置。同名记录可能使用不同线路或版本，仅供历史观察。':
   w.axis==='VERSION'?'按你确认的版本顺序显示，每个版本优先取最新完整运行。重跑和更晚的失败在下方单列。':
   '重复运行各占一个点。版本由登记记录识别，服务背后的部署变动需另存版本。'}${w.commonOnly?' 已开启共同子集。':''}</p></section>`
}

export function picker(list,chosen,w,needle){
 const match=needle.trim().toLowerCase()
 const visible=list.filter(p=>(p.system+' '+p.title+' '+p.date).toLowerCase().includes(match))
 return `<div class="pickColumns"><div><h3>可选 ${visible.length} 条</h3><div class="pickScroll">
 ${visible.map(p=>`<label class="pickRecord"><input type="checkbox" data-pick="${esc(key(p.line))}" ${chosen.includes(p)?'checked':''}>
 <span>${esc(p.system)} ${state(p.status)}<small>${esc(p.title)} · ${stamp(p.date)} · ${p.count} 题次 · ${esc(rules(p))} ${p.baseline?'· 基线':''}${p.partial?'· 局部':''}</small></span></label>`).join('')||'<p>没有匹配，清空关键词或调整筛选。</p>'}</div></div>
 <div><h3>已选 ${chosen.length} 条</h3><div class="pickScroll">${chosen.map((p,i)=>`<div class="pickRecord">
 <span>${i+1}　${esc(label(p))}<small>${esc(p.title)} · ${p.count} 题次</small></span><div class="buttons">
 ${w.scope==='V8'?'':`<button type="button" aria-label="上移第 ${i+1} 条" data-move="${i}" ${i?'':'disabled'}>↑</button>
 <button type="button" aria-label="下移第 ${i+1} 条" data-move="${i}" ${i===chosen.length-1?'disabled':''}>↓</button>`}
 <button type="button" aria-label="移除第 ${i+1} 条" data-remove="${i}">×</button></div></div>`).join('')}</div></div></div>`
}
