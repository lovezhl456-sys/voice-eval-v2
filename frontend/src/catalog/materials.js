import {app,$,main,actions,esc,title,link,button,empty,chip,options,dialog,modal,toast,go,reset,api,busy,player,rows} from '../ui.js'

import {chineseNames,chineseSuite,sourcePicker,chineseFilters,materialTags,sourceDetail} from './chinese.js'
import {labelMaterials} from '../labeling/from-material.js'

const names={...chineseNames,eot:'EOT · 话轮结束',fdb:'Full-Duplex-Bench',audiomc:'Audio MultiChallenge',audiofc:'AudioFC',seatau:'SEATauBench',entity:'τ-Entity',tauvoice:'τ-Voice',hallufdb:'HalluFDB 中文'}
let pairs=true
const picked=new Set()
const overrides=new Map()
const initial=suite=>({suite,family:'',lang:'',kind:'',q:'',page:0,scope:chineseSuite(suite)?'candidate':'',recording:'',mode:''})
let current=initial(''),epoch=0,lastRoute=''
function selector(field,hint,items){
 return `<select aria-label="${hint}" name="${field}">${options({'':hint,...items},current[field])}</select>`
}
const next=()=>materials(app.revision)
export async function materials(rev){
 const route=location.hash==='#bench/cn5'?'cn5':''
 if(lastRoute!==route){current=initial(route);lastRoute=route}
 const token=++epoch
 const [data,snaps]=await Promise.all([api('materials?'+new URLSearchParams(current)),api('materials/snapshots')])
 if(rev!==app.revision||token!==epoch)return
 const suites={}
 for(const f of data.facets)suites[f.suite]=(suites[f.suite]||0)+Number(f.n)
 const cn=chineseSuite(current.suite)
 const facets=data.facets.filter(f=>!current.suite||f.suite===current.suite||(current.suite==='cn5'&&chineseSuite(f.suite)))
 const values=k=>Object.fromEntries(facets.map(f=>[f[k],f[k]]))
 const total=Object.values(suites).reduce((a,b)=>a+b,0)
 main.innerHTML=title('公开基准','先核对原声和标注，再把选题保存为可复测的输入。',link('library','打开用例库','library'))+
 (total?sourcePicker(suites,data.facets,current,names)+`
 <section class="panel"><form id="catalogFilter" class="pad buttons">
 <input type="search" name="q" value="${esc(current.q)}" placeholder="题号、标题或内容" aria-label="搜索基准">
 ${selector('family','全部分组',values('family'))}${cn?chineseFilters(selector):selector('lang','全部语言',values('lang'))}
 ${cn?'':selector('kind','所有材料',{audio:'带原声',text:'文字或剧本'})}
 <button>筛选</button>${button('catalogReset','重置')}</form>
 <div class="panelHead"><b>${data.total} 条 · 已选 <span id="pickCount">${picked.size}</span> 题</b><div class="buttons">
 ${button('catalogPick','选择本页原声')+button('catalogClear','清空')}
 <label class="inline" ${cn?'hidden':''}><input id="pairPick" type="checkbox" ${pairs?'checked':''}>同时准备配对题</label>
 ${app.admin?button('catalogLabel','送去标注','ear'):''}${button('catalogPrepare','准备已选','add','primary')}</div></div>
 ${!data.rows.length?empty('没有符合条件的题目','试试清空筛选条件，跨页选择的题目仍会保留。',button('catalogReset','清空筛选')):rows(['选择','题目','来源与分组','可用材料',''],data.rows.map((r,i)=>`<tr><td><input aria-label="选择第 ${i+1} 题" type="checkbox" data-id="${esc(r.id)}" data-ready="${r.recorded?1:0}" ${picked.has(r.id)?'checked':''}></td>
 <td class="name">${esc(r.title)}${materialTags(r)}<p>${esc(r.metric)} · ${esc(r.lang)} ${esc(r.pairId)}</p></td>
 <td>${esc(names[r.suite]||r.suite)}<p>${esc(r.family)}</p></td>
 <td>${r.prepared?chip('已准备','green'):r.recorded?chip('可试听'):overrides.has(r.id)?chip('已绑定'):chip('需补录','amber')}</td>
 <td>${button('catalogItem:'+encodeURIComponent(r.id),'查看')}</td></tr>`).join(''),'listScroll')}
 <div class="buttons pad" ${data.total?'':'hidden'}>${current.page?button('catalogPage:prev','上一页'):''} 第 ${current.page+1} 页 ${(current.page+1)*30<data.total?button('catalogPage:next','下一页'):''}</div>
 </section>`:empty('尚未启用原始基准库','可直接导入自己的录音。部署者可按资料导入说明安装有权使用的题库。',link('library/import','导入录音','upload')))+
 (snaps.length?`<section class="panel pad gap"><h2>抽样快照</h2>${snaps.map(x=>`<div class="spread"><span>${esc(x.title)} · ${esc(x.created.slice(0,10))}</span>${button('reuseCatalog:'+x.id,'使用原选题')}</div>`).join('')}</section>`:'')
 if(!total)return
 for(const a of main.querySelectorAll('.cnHead a'))a.addEventListener('click',e=>{
  if(a.hash===location.hash && !e.metaKey && !e.ctrlKey){
   e.preventDefault();current=initial(lastRoute);busy(a,next)
  }
 })
 $('#pairPick').onchange=e=>{pairs=e.target.checked}
 $('#catalogFilter').onsubmit=e=>{e.preventDefault();Object.assign(current,Object.fromEntries(new FormData(e.target)),{page:0});busy(null,next)}
 main.querySelectorAll('[data-id]').forEach(c=>c.onchange=()=>{c.checked?picked.add(c.dataset.id):picked.delete(c.dataset.id);$('#pickCount').textContent=picked.size})
}
actions.catalogPage=k=>{current.page+=k==='prev'?-1:1;return next()}
actions.catalogPick=()=>main.querySelectorAll('input[data-ready="1"]:not(:checked)').forEach(c=>c.click())
actions.catalogClear=()=>{picked.clear();overrides.clear();return next()}
actions.catalogLabel=()=>labelMaterials(picked,()=>{picked.clear();overrides.clear()})
actions.catalogReset=()=>{current=initial(lastRoute);return next()}
actions.catalogSuite=k=>{current=initial(k===current.suite?lastRoute:k);return next()}
actions.catalogItem=async key=>{
 const group=await api('materials/group?id='+key)
 const clips=Object.fromEntries(app.samples.filter(s=>s.source==='USER').map(s=>[s.id,s.title]))
 dialog('原题与配对材料',group.map(d=>`<section class="stack gap"><h3>${esc(d.title)}</h3>
 <p>${esc(d.id)} · ${esc(d.source)} · 版本 ${esc(d.revision)}</p><p>${esc(d.preview)}</p>
 ${sourceDetail(d)}
 ${d.clips.length?d.clips.map((c,i)=>d.cn?'<label>客户原声 '+(i+1)+' · '+(c.ms/1000).toFixed(2)+' 秒'+player(c.hash,'第 '+(i+1)+' 段客户原声')+'</label>':player(c.hash)).join(''):`<label>绑定已有录音<select data-bind="${esc(d.id)}">${options({'':'请选择自己的用例',...clips},overrides.get(d.id))}</select></label>${link('library/import','先导入录音')}`}
 <details><summary>评分规则与时间标注</summary><pre>${esc(JSON.stringify(d.rule,null,2))}</pre></details>
 ${button('catalogChoose:'+encodeURIComponent(d.id),'选中此题','add')}</section>`).join(''),'listen')
 modal.querySelectorAll('[data-bind]').forEach(el=>el.onchange=()=>el.value?overrides.set(el.dataset.bind,el.value):overrides.delete(el.dataset.bind))
}
actions.catalogChoose=k=>{picked.add(decodeURIComponent(k));modal.close();return next()}
actions.catalogPrepare=async()=>{
 if(!picked.size)throw new Error('请先选择题目')
 const payload={ids:[...picked],pairs,replacements:Object.fromEntries(overrides),title:(current.suite==='cn5'?'中文五套':names[current.suite]||'公开基准')+' · '+new Date().toLocaleString('zh-CN')}
 const rev=app.revision
 const initial=JSON.stringify(payload)
 const plan=await api('materials/preview',payload)
 if(rev!==app.revision)return
 if(initial!==JSON.stringify({...payload,ids:[...picked],pairs,replacements:Object.fromEntries(overrides)}))throw new Error('选题已变化，请重新核对')
 dialog('核对选题范围',`<p class="hint">手选 ${plan.selected} 题 · 配对增加 ${plan.added} 题 · 共 ${plan.total} 题${plan.originalClips?' · '+plan.originalClips+' 段原声':''}</p>
  ${plan.missing?'<p class="warn">还有 '+plan.missing+' 题需要在详情中绑定录音。</p>':''}
  <div class="scrollRows">${plan.rows.map(r=>`<p>${chip(r.added?'配对':'手选',r.added?'blue':'')} ${esc(r.title)} ${r.missing?chip('缺录音','amber'):''}</p>`).join('')}</div>
  <p>仅准备录音和选题快照，去重后带入新建评测，不会发起模型请求。</p>
  <div class="buttons end">${button('close','返回修改')}<button class="primary" id="prepareSelection" ${plan.missing?'disabled':''}>确认准备</button></div>`)
 $('#prepareSelection').onclick=e=>busy(e.currentTarget,async()=>{
  const selected=new Set(plan.rows.map(r=>r.id))
  payload.replacements=Object.fromEntries(Object.entries(payload.replacements).filter(([id])=>selected.has(id)))
  const result=await api('materials/prepare',payload)
  if(rev!==app.revision)return
  modal.close();picked.clear();overrides.clear()
  reset({samples:result.samples});go('new');toast('已保存选题快照，共 '+result.samples.length+' 题')
 })
}
actions.reuseCatalog=async id=>{const r=await api('materials/snapshots/'+id);reset({samples:r.samples});go('new')}
