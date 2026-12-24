import {app,main,$,esc,options,title,button,actions,chip,empty,link,api,busy,dialog,modal,go,toast,rows,fail,apiFile} from '../ui.js'
import {bindDraft} from '../shared/drafts.js'
import {waveform,bindWave} from '../shared/sound.js'
const splits={train:'训练',evaluation:'评测',dev:'开发',holdout:'留出'}
const states={pending:'待审核',deferred:'待商议',listened:'已听',worded:'已对词',auto:'自动建议',approved:'通过'}
const intent={turn:'实质话轮',backchannel:'短附和',noise:'噪声',unknown:'待定'}
const endings={complete:'完整结束',hold:'仍在继续',none:'无句尾',unknown:'待定'}
let records=[],current,query='',batch='',split='',language='',index=0,readOnly=false
function picker(items,selected,label){
 return options({'':label,...Object.fromEntries([...new Set(items)].map(k=>[k,k]))},selected)
}
export async function labels(id,version,rev){
 if(!app.admin){main.innerHTML=empty('语料标注需要管理权限','解锁后查看本机授权语料。',button('unlock','管理授权'));return}
 if(id)return editor(id,version,rev)
 const list=await api('labels')
 if(app.revision!==rev)return
 records=list
 main.innerHTML=title('语料标注','按来源和划分建立批次，逐段听音、对齐词时间、复核句尾，保留每个版本。',button('newLabels','新建标注批次','add','primary'))+
 `<div class="statGrid">${[['来源',new Set(list.map(x=>x.sourceId)).size],['批次',new Set(list.map(x=>x.batch)).size],['录音记录',list.length],['片段',list.reduce((s,x)=>s+Number(x.total),0)]].map(([n,k])=>`<div class="panel pad"><p>${n}</p><b class="bigValue">${k}</b></div>`).join('')}</div>
 <section class="panel"><div class="buttons pad"><input id="labelQuery" type="search" value="${esc(query)}" placeholder="录音名或负责人">
 <select id="labelBatch" aria-label="选择标注批次">${picker(list.map(x=>x.batch),batch,'全部批次')}</select>
 <select id="labelLanguage" aria-label="标注语言">${picker(list.map(x=>x.lang),language,'全部语言')}</select>
 <select id="labelSplit" aria-label="标注划分">${options({'':'全部划分',...splits},split)}</select></div><div id="labelList"></div></section>`
 function draw(){
  const visible=list.filter(x=>(!batch||x.batch===batch)&&(!split||x.splitName===split)&&(!language||x.lang===language)&&
   (!query||[x.title,x.assignee,x.batch].join(' ').toLowerCase().includes(query.toLowerCase())))
  $('#labelList').innerHTML=visible.length?rows(['录音与批次','语言','划分','负责人','审核通过 / 总数','版本',''],visible.map(r=>`<tr><td class="name">${esc(r.title)}<p>${esc(r.batch)}</p></td>
  <td>${esc(r.lang)}</td><td>${chip(splits[r.splitName]||r.splitName)}</td><td>${esc(r.assignee||'未分配')}</td>
  <td>${r.complete} / ${r.total}<div class="meter"><i style="width:${100*r.complete/(r.total||1)}%"></i></div></td>
  <td>v${r.version}</td><td>${link('labels/'+r.id,'听音标注','ear','text')}</td></tr>`).join(''),'labTable'):empty('没有匹配的标注','选择用例建立新批次，或切换筛选范围。',link('library','用例库'))
 }
 $('#labelQuery').oninput=e=>{query=e.target.value;draw()}
 $('#labelBatch').onchange=e=>{batch=e.target.value;draw()}
 $('#labelSplit').onchange=e=>{split=e.target.value;draw()}
 $('#labelLanguage').onchange=e=>{language=e.target.value;draw()}
 draw()
}
actions.newLabels=()=>{
 dialog('新建标注批次',`<form id="labelCreation"><div class="labGrid">
 <label>批次名称<input required name="name" maxlength="110"></label><label>负责人<input required name="assignee" maxlength="60"></label>
 <label>语言<input required name="lang" value="zh" maxlength="30"></label><label>用途<select name="split">${options(splits,'evaluation')}</select></label></div>
 <label>来源与授权范围<input required name="rights" maxlength="250"></label>
 <label class="inline"><input type="checkbox" name="allowed">我拥有训练使用授权，允许导出审核通过的片段（仅训练组）</label>
 <div class="scrollRows">${app.samples.filter(s=>s.source==='USER').map(s=>`<label class="inline"><input type="checkbox" name="samples" value="${esc(s.id)}">${esc(s.title)}</label>`).join('')}</div>
 <div class="buttons">${link('library/import','补录音','upload')}<button class="primary">创建并开始标注</button></div></form>`,'listen')
 $('#labelCreation').onsubmit=e=>{
  e.preventDefault();const b=new FormData(e.target)
  busy(e.submitter,async()=>{
   const r=await api('labels',{...Object.fromEntries(b),allowed:b.has('allowed'),samples:b.getAll('samples')})
   modal.close();go('labels/'+r.ids[0])
  })
 }
}
async function editor(id,version,rev){
 const result=await api('labels/'+id+'?version='+(Number(version)||0))
 if(app.revision!==rev)return
 if(id!==current?.id)index=0
 current=result.data
 const d=current
 readOnly=d.version!==result.versions[0].version
 index=Math.min(index,d.items.length)
 main.innerHTML=title(d.title,d.batch+' · '+d.lang+' · '+(splits[d.split]||d.split)+' · '+(d.assignee||'未分配'),link('labels','返回标注库','back')+
 (!readOnly?button('assignLabel','分配'):'')+(d.allowed&&d.split==='train'?button('exportLabel','导出训练包','archive'):'') )+
 `<section class="panel pad"><div class="spread"><p>${esc(d.rights)}　${chip(d.allowed?'训练需审核':'禁止训练导出',d.allowed?'green':'amber')}</p>
 <label>标注版本<select id="revisionPick">${options(Object.fromEntries(result.versions.map(v=>[v.version,'v'+v.version+(v.version===result.versions[0].version?' · 当前':' · 只读')])),String(d.version))}</select></label></div>
 ${waveform([{name:'原声',id:d.track},{name:'对侧',id:d.other}])}</section>
 <div class="labelDesk gap"><section class="panel pad"><div class="spread"><h2>片段 · ${d.items.length}</h2>${readOnly?'':button('segment:'+d.items.length,'新增','add')}</div>
 <div class="scrollRows" id="segments">${d.items.map((x,i)=>`<button data-act="segment:${i}" class="segment ${index===i?'selected':''}"><b>${i+1} · ${x.startMs}–${x.endMs} ms</b><span>${esc(x.text||'无转写')}</span><small>${esc(states[x.status]||x.status)}</small></button>`).join('')}</div></section>
 <section class="panel pad" id="labelEdit"></section></div>`
 $('#revisionPick').onchange=e=>go('labels/'+d.id+'/'+e.target.value)
 bindWave(main).catch(fail);drawItem()
}
actions.segment=i=>{index=+i;drawItem()}
actions.assignLabel=async()=>{
 const assignee=window.prompt('将这份录音分配给谁？',current.assignee)
 if(!assignee)return
 await api('labels/'+current.id,{version:current.version,assignee});go('labels/'+current.id)
}
actions.exportLabel=()=>apiFile('labels/'+current.id+'/export?version='+current.version,'training-v'+current.version+'.zip')
const audio=()=>main.querySelector('audio')
function drawItem(){
 const d=current,v=d.items[index]||{startMs:0,endMs:Math.min(2000,d.durationMs),words:[],status:'pending',intent:'turn',tail:'unknown'}
 main.querySelectorAll('.segment').forEach((b,i)=>b.classList.toggle('selected',i===index))
 const el=$('#labelEdit')
 el.innerHTML=`<form id="saveLabel"><div class="spread"><h2>片段 ${index+1}</h2>${button('clipPlay','复听区间','play')}</div>
 <fieldset ${readOnly?'disabled':''}><div class="labGrid">
 ${['startMs','endMs'].map((k,i)=>`<label>${i?'结束':'开始'} ms<input name="${k}" type="number" min="0" max="${d.durationMs}" value="${v[k]}" required>${button('takeTime:'+k,'使用播放位置',null,'text')}</label>`).join('')}
 <label>话轮意图<select name="intent">${options(intent,v.intent)}</select></label><label>句尾<select name="tail">${options(endings,v.tail)}</select></label></div>
 <label>转写<textarea name="text" maxlength="4000">${esc(v.text)}</textarea></label>
 <label>逐词时间，每行填写「开始毫秒 结束毫秒 词」<textarea rows="6" name="words" placeholder="0 210 您好">${esc((v.words||[]).map(w=>[w.start,w.end,w.word].join(' ')).join('\n'))}</textarea></label>
 <div class="buttons">${(v.words||[]).map(w=>button('word:'+w.start+','+w.end,w.word,null,'ghost')).join('')}</div>
 <p>原状态 ${esc(states[v.status]||v.status)} · 重叠 ${v.overlapMs||0} ms · ${esc((v.risks||[]).join('、'))}</p>
 <label>复核意见与声学说明<textarea name="notes" maxlength="1200">${esc(v.notes)}</textarea></label>
 <label>复核状态<select name="status">${options({pending:'待审核',listened:'已复听',deferred:'待商议',approved:'审核通过'},v.status)}</select></label>
 ${readOnly?'':'<button class="primary">校验并保存新版本</button>'}</fieldset></form>`
 const position=index
 const draft=readOnly?null:bindDraft($('#saveLabel'),['label',d.id,position],
  ['startMs','endMs','text','words','notes','intent','tail','status'],{version:d.version})
 $('#saveLabel').onsubmit=e=>{
  e.preventDefault();const raw=Object.fromEntries(new FormData(e.target))
  busy(e.submitter,async()=>{
   const words=raw.words.split('\n').filter(s=>s.trim()).map(s=>{
    const [a,b,...rest]=s.trim().split(/\s+/)
    if(!Number.isInteger(+a)||!Number.isInteger(+b)||!rest.length)throw new Error('检查逐词时间格式')
    return {start:+a,end:+b,word:rest.join(' ')}
   })
   const form=e.target
   form.inert=true
   try{
    await api('labels/'+d.id,{version:d.version,index:position,item:{...raw,startMs:+raw.startMs,endMs:+raw.endMs,words}})
    draft.clear()
    toast('已保存标注，旧版本可回查')
    if(current===d&&$('#saveLabel'))go('labels/'+d.id)
   }finally{form.inert=false}
  })
 }
}
function listen(a,b){
 if(b<=a)throw new Error('结束点须在开始点之后')
 const el=audio();el.currentTime=a/1000
 const stop=()=>{if(el.currentTime>=b/1000){el.pause();el.removeEventListener('timeupdate',stop)}}
 el.addEventListener('timeupdate',stop);el.onpause=()=>el.removeEventListener('timeupdate',stop);return el.play()
}
actions.takeTime=k=>{
 const input=$('#saveLabel').elements[k]
 input.value=Math.round(audio().currentTime*1000)
 input.dispatchEvent(new Event('input',{bubbles:true}))
}
actions.clipPlay=()=>listen(+$('#saveLabel').elements.startMs.value,+$('#saveLabel').elements.endMs.value)
actions.word=k=>listen(...k.split(',').map(Number))
