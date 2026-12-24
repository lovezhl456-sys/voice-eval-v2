import {app,$,actions,button,dialog,api,busy,modal,draft,go,toast,reset,esc,routes,date,empty,link} from '../ui.js'

export const openRecipes=()=>button('recipes','评测方案','sets')
export const saveRecipeButton=()=>app.admin?button('saveRecipe','保存为方案','sets','text'):''
const selection=p=>p.samples.length+' 题 × '+p.targets.length+' 版 × '+p.repeats+' 遍'
const activeDraft=()=>draft.samples.length||draft.targets.length||draft.title||draft.basis||draft.selection

export function saveRecipe(input){
 const name=input.title.trim().slice(0,100)
 dialog('保存为评测方案',`<form id="saveRecipe">
 <label>方案名<input name="name" value="${esc(name)}" required maxlength="100" placeholder="例如 售后首声回归" autofocus></label>
 <p class="hint">${selection(input)} · ${routes[input.mode]}</p>
 <p>保留录音顺序、系统版本、线路和遍数。不保存预算、授权或连接凭据。每次复用都需要重新预检。</p>
 <div class="buttons end">${button('close','取消')}<button class="primary">保存方案</button></div></form>`)
 $('#saveRecipe').onsubmit=e=>{
  e.preventDefault()
  const title=e.target.elements.name.value.trim()
  busy(e.submitter,async()=>{
   await api('recipes',{name:title,input:{...input,title:input.title.trim()||title}})
   modal.close();toast('已保存，可在“评测方案”中复用')
  })
 }
}
actions.saveRecipe=()=>saveRecipe({...draft})

actions.recipes=async option=>{
 const archived=option==='hidden'
 const rev=app.revision
 const recipes=await api('recipes?archived='+archived)
 if(rev!==app.revision)return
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
 const hide=param.startsWith('hide')
 await api('recipes/'+param.slice(4)+'/state',{archived:hide})
 await actions.recipes(hide?'all':'hidden')
}
actions.applyRecipe=async id=>{
 const rev=app.revision
 const {input,versions,warnings}=await api('recipes/'+id)
 if(rev!==app.revision)return
 const unavailable=input.samples.filter(id=>!app.samples.some(sample=>sample.id===id))
 dialog('核对评测方案',`<h3>${esc(input.title)}</h3><div class="hint">${selection(input)} · ${routes[input.mode]}<p>${esc(versions.join(' / '))}</p></div>
 ${warnings.map(s=>'<p class="warn">'+esc(s)+'</p>').join('')}
 ${unavailable.length?'<p class="warn">有 '+unavailable.length+' 题不可用，已阻止不完整的复用。</p>':
 '<p>将'+(activeDraft()?'替换现有':'生成新的')+'评测草稿。接下来仍可调整系统和选题，不会自动提交。</p>'}
 <div class="buttons end">${button('recipes','返回方案')+(!unavailable.length?button('confirmRecipe','带入新建评测','add','primary'):'')}</div>`)
 const confirm=$('[data-act="confirmRecipe"]')
 if(confirm)confirm.onclick=()=>{reset(input);modal.close();go('new')}
}
