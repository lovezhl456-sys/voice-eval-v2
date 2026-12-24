import {app,$,main,actions,esc,link,button,chip,options,dialog,modal,toast,go,draft,api,busy,rows} from '../ui.js'
export const toolsFor=g=>chip('v'+g.version)+(g.paused?chip('已暂停','amber'):'')+
 button('pauseSet:'+g.id,g.paused?'恢复':'暂停')+button('appendSet:'+g.id,'追加录音')+button('setLog:'+g.id,'修改记录')
async function edit(g,patch){
 await api('sets/'+g.id,{version:g.version,...patch})
 modal.close();go('sets')
}
actions.pauseSet=id=>{
 const g=app.sets.find(x=>x.id===id)
 return edit(g,{paused:!g.paused})
}
actions.appendSet=id=>{
 const g=app.sets.find(x=>x.id===id)
 dialog('追加到 '+g.name,`<form id="appendSet"><div class="scrollRows">${app.samples.filter(s=>!g.samples.includes(s.id)).map(x=>`<label class="inline"><input type="checkbox" name="append" value="${esc(x.id)}">${esc(x.title)}</label>`).join('')}</div><button class="primary">保存新版本</button></form>`)
 $('#appendSet').onsubmit=e=>{e.preventDefault();const append=new FormData(e.target).getAll('append');if(append.length)busy(e.submitter,()=>edit(g,{append}))}
}
actions.setLog=async id=>{
 const log=await api('sets/'+id+'/history')
 const src=await api('sets/'+id+'/sources')
 dialog('回归集修改记录',(src.items?'<p>旧版共 '+src.items.length+' 个配置与轮次，当前题集已按录音去重。新建评测时需重新选择目标和轮次。</p>'+rows(['原系统','配置','遍数'],src.items.map(v=>'<tr><td>'+esc(v.engine)+'</td><td>'+esc(v.slot)+'</td><td>'+esc(v.round)+'</td></tr>').join(''),'labTable'):'')+log.map(v=>`<details><summary>v${v.version} · ${v.paused?'暂停':'启用'} · ${esc(v.created)}</summary><p>${JSON.parse(v.samples).map(x=>esc(app.samples.find(s=>s.id===x)?.title||'示例录音')).join('、')}</p></details>`).join(''))
}
actions.holdout=async()=>{
 const items=await api('holdouts')
 const groups=[...new Set(items.map(x=>x.family))]
 const choices={HOLDOUT:'独立留出',DEVELOP:'开发',REGRESSION:'回归'}
 dialog('中文样本与同源组',`<p>换音色、增噪或同一脚本请放入同一组。留出组用于评测后应转回归，已经评测的录音不能再作为独立留出题。</p>
 <form id="splitForm"><label>同源组名<input name="family" required maxlength="100" list="groupNames"><datalist id="groupNames">${groups.map(k=>`<option value="${esc(k)}">`).join('')}</datalist></label>
 <label>划分<select name="split">${options(choices,'HOLDOUT')}</select></label>
 <div class="scrollRows">${app.samples.filter(s=>s.source==='USER').map(s=>`<label class="inline"><input type="checkbox" name="samples" value="${esc(s.id)}" ${draft.samples.includes(s.id)?'checked':''}>${esc(s.title)}</label>`).join('')}</div>
 <button class="primary">保存分组</button></form>
 ${rows(['同源组','用例','划分','首次使用'],items.map(v=>`<tr><td>${esc(v.family)}</td><td>${esc(v.title)}</td><td>${choices[v.splitName]}</td><td>${v.usedJob?link('report/'+v.usedJob,'查看任务'):'未用'}</td></tr>`).join(''),'labTable')}`,'listen')
 $('#splitForm').onsubmit=e=>{e.preventDefault();const b=new FormData(e.target);busy(e.submitter,async()=>{
  await api('holdouts',{family:b.get('family'),split:b.get('split'),samples:b.getAll('samples')})
  await actions.holdout();toast('已保存同源组')
 })}
}
