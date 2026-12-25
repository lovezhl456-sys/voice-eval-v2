import {api,dialog,modal,esc,button,state,toast,busy,link} from '../../ui.js'
import {working} from '../jobs.js'

const pageSize=40
const verbs=['暂停','继续','重试']
const names=['暂停进行中','继续已暂停','重试异常']
const group=t=>working(t)?0:t.state==='PAUSED'?1:['FAILED','INTERRUPTED'].includes(t.state)?2:3

function time(t){
 const s=(Date.parse(t.updated)-Date.parse(t.created))/1000
 return Number.isFinite(s)&&s>0?s<60?s.toFixed(1)+' 秒':Math.floor(s/60)+' 分 '+Math.floor(s%60)+' 秒':''
}

export function manage(records,progress,selected,refresh){
 const items=records.map(r=>({r,t:progress.get(r.id)})).filter(v=>v.t)
 if(!items.length)throw new Error('当前筛选没有预标任务')
 // 弹窗打开时排好顺序。后续仅更新任务内容，避免完成一条就把下一行挪到鼠标下。
 items.sort((a,b)=>group(a.t)-group(b.t)||String(b.t.updated).localeCompare(a.t.updated))
 const batches=[...new Set(items.map(({r})=>r.batch))]
 const picked=items.filter(x=>selected.has(x.r.id)).length
 dialog('预标进度',`<div id="labelProgressDetail">
  <p class="small">${batches.length===1?esc(batches[0]):'跨 '+batches.length+' 批'} · 打开时的录音清单，处理期间自动更新进度。</p>
  <div class="batchBar"><b role="status"></b>${button('refreshLabelTasks','更新进度','repeat','text')}</div>
  <div class="progressTools">
   <input type="search" id="progressSearch" aria-label="查找预标任务" placeholder="搜索录音或批次">
   <select id="progressFilter" aria-label="按预标状态筛选"><option value="">全部状态</option>
    <option value="0">进行中</option><option value="1">已暂停</option><option value="2">异常</option><option value="3">已完成</option></select>
   ${picked?'<label class="inline"><input type="checkbox" id="progressPicked">只看已勾选的 '+picked+' 份</label>':''}
  </div>
  <div class="labelProgressList"></div>
  <div class="spread progressPages"><span class="small" role="status"></span><div class="buttons">
   <button id="progressBack" type="button">上一页</button><button id="progressNext" type="button">下一页</button></div></div>
  <p class="small" id="progressScope"></p>
  <div class="buttons end">${names.map((name,i)=>button('controlLabels:'+i,name,null,i===1?'primary':'secondary')).join('')}</div>
  </div>`,'listen')
 const box=modal.querySelector('#labelProgressDetail'),q=s=>box.querySelector(s)
 const update=q('[data-act="refreshLabelTasks"]'),list=q('.labelProgressList')
 const buttons=Array.from(box.querySelectorAll('[data-act^="controlLabels:"]'))
 const search=q('#progressSearch'),filter=q('#progressFilter'),pickedOnly=q('#progressPicked')
 const back=q('#progressBack'),next=q('#progressNext')
 const live=()=>box.isConnected&&modal.open
 let page=0,groups=[],stamp=0,shown=[]
 function control(btn,i,tasks){
  if(!tasks.length||box.inert)return
  const entries=tasks.map(t=>({annotation:t.annotation,task:t.id}))
  busy(btn,async()=>{
   box.inert=true
   try{
    const result=await api('labels/prelabel/control',{operation:i?'resume':'pause',entries})
    if(!live()){if(!modal.open)refresh();return}
    const same=result.filter(r=>r.state==='UNCHANGED')
    toast('已处理 '+(result.length-same.length)+' 份'+(same.length?'，'+same.length+' 份未变更，'+same[0].notice:''))
    modal.close()
    refresh()
   }finally{box.inert=false}
  })
 }
 function paint(reset){
  const text=search.value.trim().toLowerCase(),choice=filter.value
  const matches=items.filter(({r,t})=>(!choice||group(t)===Number(choice))&&(!pickedOnly?.checked||selected.has(r.id))
   &&(!text||[r.title,r.batch].join(' ').toLowerCase().includes(text)))
  groups=[[],[],[],[]]
  for(const {t}of matches)groups[group(t)].push(t)
  const [active,paused,failed,done]=groups
  q('.batchBar b').textContent=done.length+' / '+matches.length+' 份完成 · '+active.length+' 份进行中 · '+(paused.length+failed.length)+' 份暂停或异常'
  const pages=Math.ceil(matches.length/pageSize)
  page=reset?0:Math.max(0,Math.min(page,pages-1))
  const offset=page*pageSize,part=matches.slice(offset,offset+pageSize)
  const rebuild=reset||shown.length!==part.length||part.some((v,i)=>v!==shown[i])
  if(rebuild){
   const position=list.scrollTop
   if(list.contains(document.activeElement))filter.focus({preventScroll:true})
   list.innerHTML=part.map(({r})=>`<div><div>${link('labels/'+r.id,r.title)}${batches.length>1?'<small>'+esc(r.batch)+'</small>':''}</div><span></span><span></span><button class="text" type="button"></button></div>`).join('')||
    '<p class="small">没有符合条件的任务。试试调整状态或搜索内容。</p>'
   shown=part
   list.scrollTop=reset?0:position
  }
  part.forEach((item,i)=>{
   const {r,t}=item
   if(!rebuild&&item.drawn===t&&item.version===r.version)return
   item.drawn=t;item.version=r.version
   const row=list.children[i].children,action=row[3],index=group(t)
   row[1].innerHTML=state(t.state)+' '+t.done+' / '+(t.total||'…')+' 段'
   row[2].textContent=(t.notice||(!working(t)&&time(t))||'排队或处理')+(r.version>t.outputVersion&&t.outputVersion?' · 已有后续修订':'')
   if(index===3&&document.activeElement===action)update.focus({preventScroll:true})
   action.hidden=index===3
   if(index!==3){
    action.textContent=verbs[index]
    action.setAttribute('aria-label',verbs[index]+' '+r.title)
    action.onclick=()=>control(action,index,[t])
   }
  })
  q('.progressPages span').textContent=(part.length?(offset+1)+'–'+(offset+part.length)+' / ':'')+matches.length+' 份'
  q('.progressPages .buttons').hidden=pages<=1
  back.disabled=page===0;next.disabled=page+1>=pages
  const actionable=matches.length!==done.length
  q('#progressScope').textContent=actionable?'单行只处理本条。下方批量操作覆盖筛选结果的所有页，每种状态最多取前 200 份。已完成的片段保留。':'用时从提交算起，含排队。'
  buttons.forEach((b,i)=>{
   if(!groups[i].length&&document.activeElement===b)update.focus({preventScroll:true})
   b.hidden=!groups[i].length
   b.textContent=names[i]+' · '+Math.min(200,groups[i].length)+' 份'
  })
 }
 function render(current,stateMap){
  if(!live()||box.inert)return
  stamp++
  const byId=new Map(current.map(r=>[r.id,r]))
  for(const item of items){
   item.r=byId.get(item.r.id)||item.r
   item.t=stateMap.get(item.r.id)||item.t
  }
  paint(false)
 }
 paint(true)
 search.oninput=filter.onchange=()=>paint(true)
 if(pickedOnly)pickedOnly.onchange=()=>paint(true)
 for(const b of [back,next])b.onclick=()=>{page+=b===back?-1:1;paint(false);list.scrollTop=0}
 update.onclick=()=>busy(update,async()=>{
  const prior=stamp
  const data=await api('labels/prelabel?compact=true')
  if(prior===stamp)render([],new Map(data.tasks.map(t=>[t.annotation,t])))
 })
 buttons.forEach((b,i)=>{b.onclick=()=>control(b,i,groups[i].slice(0,200))})
 return render
}
