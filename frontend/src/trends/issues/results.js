import {empty} from '../../ui.js'
import {groupView,cardView,timeline,symptom,scopeLabel,name} from './views.js'
import {pageSteps} from './data.js'

const PAGE_SIZE=40
const labels=new WeakMap()
function searchLabel(run){
 if(!labels.has(run)){
  const text=[name(run),run.title,run.version,scopeLabel(run.scope)].join(' ')
  labels.set(run,text.toLowerCase())
 }
 return labels.get(run)
}

// 报告入口只限制哪些问题可见。关联历史和可判分母始终采用同一份跨批查询结果。
function matchingItems(data,scope,state){
 const {job,focus,scoped}=scope
 const {family,symptom:kind,tab}=state
 const needle=state.text.trim().toLowerCase()
 const matches=text=>!needle||text.toLowerCase().includes(needle)
 const includesSource=steps=>steps.some(p=>p.run===focus?.id||data.byId.get(p.run)?.job===job)
 const matchesRun=run=>(!family||run.scope.family===family)&&
  (!kind||run.symptoms.includes(kind))&&(!needle||searchLabel(run).includes(needle))
 if(tab==='groups'){
  return data.groups.filter(group=>{
   if(job&&!includesSource(group.steps))return false
   if(family&&family!==group.scope.family)return false
   if(kind&&kind!==group.symptom)return false
   if(matches(symptom(group.symptom)+' '+scopeLabel(group.scope)))return true
   return group.steps.some(p=>matchesRun(data.byId.get(p.run)))
  })
 }
 if(tab==='cards'){
  return data.cards.filter(card=>{
   if(job&&!includesSource(card.links)){
    const followups=[...Object.values(card.checks),...Object.values(data.relapses?.[card.id]||{})]
    if(!followups.some(id=>data.byId.get(id)?.job===job))return false
   }
   if(kind&&kind!==card.symptom)return false
   if(family&&!card.links.some(p=>data.byId.get(p.run)?.scope.family===family))return false
   if(matches(card.title+' '+symptom(card.symptom)))return true
   return card.links.some(p=>data.byId.has(p.run)&&matchesRun(data.byId.get(p.run)))
  }).sort((a,b)=>b.version-a.version)
 }
 return scoped.filter(matchesRun).reverse()
}

function pageBody(list,data,state){
 if(!list.length)return empty(state.tab==='cards'?'暂无匹配的人工记录':'暂无匹配项',
  '可清空筛选或从原始题次中选择通话，固定听点并确认症状。','<button data-tab="runs">查看原始题次</button>')
 if(state.tab==='groups')return list.map(g=>groupView(g,data.groups.indexOf(g),data)).join('')
 if(state.tab==='cards')return list.map(c=>cardView(c,data,state.cards.includes(c.id))).join('')
 const steps=list.map(r=>({run:r.id,state:r.reference?'引用旧通话':r.symptoms.map(symptom).join('、')||'无异常线索'}))
 return '<section class="panel pad" data-issue-steps>'+timeline(steps,data)+'</section>'
}

function restoreSelection(box,state){
 const chosen=new Set(state.selection[box.dataset.issueSteps]||[])
 for(const input of box.querySelectorAll('[data-issue-check]'))input.checked=chosen.has(input.dataset.issueCheck)
 box.querySelector('[data-issue-count]').textContent=chosen.size?'已选 '+chosen.size+' 题次':''
}

// 大组按需展开，内层历史分页独立于外层问题列表。换页后仍能按本组勾选项生成复测草稿。
function bindTimeline(box,key,group,data,state,remember){
 box.dataset.issueSteps=key
 function render(){
  const {page,pages,rows}=pageSteps(group.steps,state.stepPages[key])
  state.stepPages[key]=page
  const nav=pages>1?'<small>第 '+(page+1)+' / '+pages+' 页 · 共 '+group.steps.length+' 条</small>'+
   (page?'<button type="button" data-step-page="-1">较新记录</button>':'')+
   (page+1<pages?'<button type="button" data-step-page="1">较早记录</button>':''):''
  box.innerHTML=timeline(rows,data,group,nav)
  restoreSelection(box,state)
 }
 box.onclick=e=>{
  const pager=e.target.closest('[data-step-page]')
  if(!pager)return
  state.stepPages[key]+=Number(pager.dataset.stepPage)
  render()
  remember()
  const next=box.querySelector('[data-step-page="'+pager.dataset.stepPage+'"]')||box.querySelector('[data-step-page]')
  next?.focus()
 }
 render()
}

function bindExpansion(el,data,state,fresh,remember){
 const group=data.groups[el.dataset.index]
 const key=group?group.first+group.symptom:el.dataset.issueId
 const field=group?'panel':'cards'
 function fill(){
  const box=el.querySelector('[data-issue-steps]')
  if(el.open&&box&&!box.children.length)bindTimeline(box,key,group,data,state,remember)
 }
 el.open=state[field].includes(key)
 fill()
 el.ontoggle=()=>{
  if(!el.isConnected||!fresh())return
  fill()
  state[field]=state[field].filter(k=>k!==key)
  if(el.open)state[field].push(key)
  remember()
 }
}

export function renderResults(root,data,scope,state,fresh,remember){
 const out=root.querySelector('#issueResults')
 for(const tab of root.querySelectorAll('[data-tab]')){
  const selected=tab.dataset.tab===state.tab
  tab.classList.toggle('selected',selected)
  tab.setAttribute('aria-pressed',String(selected))
 }
 const items=matchingItems(data,scope,state)
 const max=Math.max(1,Math.ceil(items.length/PAGE_SIZE))
 state.page=Math.min(Math.max(0,state.page),max-1)
 const list=items.slice(PAGE_SIZE*state.page,PAGE_SIZE*(state.page+1))
 out.innerHTML='<div class="spread"><p role="status">'+items.length+' 项 · 第 '+(state.page+1)+' / '+max+' 页</p><div class="buttons">'+
  (state.page?'<button data-page="-1">上一页</button>':'')+
  (state.page+1<max?'<button data-page="1">下一页</button>':'')+'</div></div>'+pageBody(list,data,state)
 if(state.tab==='runs'&&list.length)restoreSelection(out.querySelector('[data-issue-steps]'),state)
 for(const el of out.querySelectorAll('.issueGroup,.issueCard'))bindExpansion(el,data,state,fresh,remember)
 remember()
}
