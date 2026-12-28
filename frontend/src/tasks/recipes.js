import {planInput,protectedPlan} from '../planning/draft-store.js'
import {loadDraft,replacementNote,watchDraft} from '../planning/handoff.js'
import {conflicts,sampleIndex} from '../planning/catalog.js'
import {app,$,actions,button,dialog,watchDialog,api,busy,modal,draft,go,toast,esc,routes,date,empty,link} from '../ui.js'

export const openRecipes=()=>button('recipes','评测方案','sets')
export const saveRecipeButton=()=>app.admin?button('saveRecipe','保存为方案','sets','text'):''
const selection=p=>p.samples.length+' 题 × '+p.targets.length+' 版 × '+p.repeats+' 遍'
let generation=0
function watchRequest(){
 const ticket=++generation,current=watchDialog(),valid=watchDraft()
 return ()=>ticket===generation&&valid()&&current()
}

export function saveRecipe(input){
 const name=input.title.trim().slice(0,100)
 dialog('保存为评测方案',`<form id="saveRecipe">
 <label>方案名<input name="name" value="${esc(name)}" required maxlength="100" placeholder="例如 售后首声回归" autofocus></label>
 <p class="hint">${selection(input)} · ${routes[input.mode]}</p>
 <p>保留录音顺序、系统版本、线路和遍数。不保存预算、授权或连接凭据。每次复用都需要重新预检。</p>
 <div class="buttons end">${button('close','取消')}<button class="primary">保存方案</button></div></form>`)
 $('#saveRecipe').onsubmit=e=>{
  e.preventDefault()
  const title=e.target.elements.name.value.trim(),current=watchRequest()
  busy(e.submitter,async()=>{
   await api('recipes',{name:title,input:{...planInput(input),title:input.title.trim()||title}})
   if(!current())return
   modal.close();toast('已保存，可在“评测方案”中复用')
  })
 }
}
actions.saveRecipe=()=>saveRecipe(planInput(draft))

actions.recipes=async option=>{
 const archived=option==='hidden'
 const current=watchRequest()
 const recipes=await api('recipes?archived='+archived)
 if(!current())return
 dialog('评测方案',`<div class="spread">
  <input type="search" aria-label="搜索评测方案" placeholder="方案名、系统或版本" id="searchRecipes">
  ${button('recipes:'+(archived?'all':'hidden'),archived?'返回方案':'查看已归档',null,'text')}</div>
  <div class="recipeList"></div>`,'wide')
 function draw(){
  const q=$('#searchRecipes').value.toLowerCase().trim()
  const list=recipes.filter(r=>[r.name,...r.versions].join(' ').toLowerCase().includes(q))
  $('.recipeList').innerHTML=list.length?list.map(r=>`<article>
   <h3>${esc(r.name)}</h3>
   <p>${routes[r.mode]} · ${r.samples} 题 × ${r.versions.length} 版 × ${r.repeats} 遍 · ${date(r.created)}</p>
   <p class="small">${esc(r.versions.join(' / '))}</p>
   <div class="buttons">${archived?'':button('applyRecipe:'+r.id,'核对并使用','repeat','primary')}
   ${app.regressionEnabled&&app.admin&&!archived?link('regression/new/recipe~'+r.id,'创建回归计划','repeat','text'):''}
   ${app.admin?button('archiveRecipe:'+(archived?'show':'hide')+r.id,archived?'恢复':'归档',null,'text'):''}</div>
  </article>`).join(''):empty(q?'没有匹配方案':archived?'暂无已归档方案':'还没有评测方案',q?'换一个关键词试试。':archived?'归档不删除历史记录。':'在新建评测中选好录音和系统，点“保存为方案”。',q||archived?'':link('new','新建评测','add'))
 }
 $('#searchRecipes').oninput=draw;draw()
}
actions.archiveRecipe=async param=>{
 const hide=param.startsWith('hide'),current=watchRequest()
 await api('recipes/'+param.slice(4)+'/state',{archived:hide})
 if(current())await actions.recipes(hide?'all':'hidden')
}
actions.applyRecipe=async id=>{
 const current=watchRequest()
 const {input,versions,warnings}=await api('recipes/'+id)
 if(!current())return
 const samples=sampleIndex()
 const issues=[...warnings,...conflicts(input)]
 if(!input.samples.length||!input.targets.length||protectedPlan(input))issues.push('此方案不含可复用的普通评测范围。')
 dialog('核对评测方案',`<h3>${esc(input.title)}</h3><div class="hint">${selection(input)} · ${routes[input.mode]}<p>${esc(versions.join(' / '))}</p></div>
 <details><summary>核对 ${input.samples.length} 题及顺序</summary><ol class="scrollRows">${input.samples.map(key=>'<li>'+esc(samples.get(key)?.title||'用例已失效')+'</li>').join('')}</ol></details>
 ${issues.map(s=>'<p class="warn">'+esc(s)+'</p>').join('')}
 <p>${issues.length?'方案暂不可用，请核对原题和系统，现有草稿保留。':esc(replacementNote())+'仍可调整系统和选题，需重新预检。'}</p>
 <div class="buttons end">${button('recipes','返回方案')+(!issues.length?button('confirmRecipe','带入新建评测','add','primary'):'')}</div>`)
 const confirm=$('[data-act="confirmRecipe"]')
 if(!confirm)return
 confirm.onclick=()=>busy(confirm,async()=>{
  const valid=watchRequest()
  const latest=await api('recipes/'+id)
  if(!valid())return
  if(latest.warnings.length||conflicts(latest.input).length||
    JSON.stringify(planInput(latest.input))!==JSON.stringify(planInput(input))||JSON.stringify(latest.versions)!==JSON.stringify(versions))
   throw Error('方案已变化或失效，请返回重新核对。当前草稿未改变。')
  loadDraft(input,'已保存方案','recipe')
  modal.close();go('new')
 })
}
