import {app,$,main,actions,esc,title,link,button,empty,chip,options,dialog,modal,toast,go,api,busy,rows,millis,date,state,outcomes,fail} from '../ui.js'
import {waveform,bindWave} from '../shared/sound.js'
import {bindDraft} from '../shared/drafts.js'
import {download} from '../shared/export.js'
import {readRecognition,recognitionPair} from './recognition.js'
import {returnPoint} from '../shared/position.js'
import {readVisit,saveVisit,missingSearch,guardList} from '../shared/list-visit.js'

let list=[],page=0,q='',kind='',job='',reviewer='听评人 1'
let marked=new Set()
const feedback={PASS:'通过',FAIL:'不通过',UNKNOWN:'待确认'}
const grades={natural:'自然度',timing:'接话时机',tone:'语气',clear:'清晰度'}
const encoded=encodeURIComponent
const callRoute=()=>job?'calls/batch/'+job:'calls'
export async function calls(id,part,rev){
 if(id&&id!=='batch')return detail(id,'',Number(part?.split('?')[0])||1,rev)
 job=id==='batch'?part:''
 const context=app.workTab.data
 marked=new Set(context.marked||[])
 const {params,search,missing}=readVisit()
 page=Number(params.get('page')||0)
 kind=params.get('state')||''
 q=search
 if(missing||!Number.isSafeInteger(page)||page<0||kind&&!['DONE','FAILED','CANCELLED'].includes(kind)&&!Object.hasOwn(outcomes,kind)){
  main.innerHTML=empty('通话筛选未恢复',missing?missingSearch:'原状态或页码不可用。',link(callRoute(),'清空筛选'))
  return
 }
 const data=await api('calls?'+new URLSearchParams({q,state:kind,page,job}))
 if(rev!==app.revision)return
 list=data.slice(0,40)
 history.replaceState({...history.state,callQueue:list.filter(x=>x.mixed).map(x=>x.reused||x.id)},'')
 main.innerHTML=title('通话记录','按批次、系统、题号或结果定位。选择通话可建立匿名顺序的双人听评。',(app.admin?link('probes','固定流程拨测','phone'):'')+link('blind','盲评校准','ear'))+
 `<section class="panel"><form id="callFilters" class="buttons pad"><input type="search" placeholder="搜索录音、版本、批次" value="${esc(q)}">
 <select aria-label="按通话结果筛选">${options({'':'全部结果',DONE:'执行完成',CANCELLED:'已取消',FAILED:'执行失败',...outcomes},kind)}</select>
 <button>筛选</button>${job?link('calls','清除批次条件'):''}${button('createBlind','创建盲评组','ear','primary')+button('exportCalls','脱敏导出本页')}</form>
 ${list.length?rows(['','题目与批次','系统版本','轮次','状态','首声','听评',''],list.map((r,i)=>`<tr data-row-key="${esc(r.id)}">
 <td><input type="checkbox" data-mark="${esc(r.reused||r.id)}" aria-label="选择通话 ${i+1}" ${marked.has(r.reused||r.id)?'checked':''} ${r.mixed&&r.status==='DONE'?'':'disabled'}></td>
 <td class="name">${esc(r.title)}<p>${esc(r.batch)} · ${date(r.created)}</p></td><td>${esc(r.systemName)}<p>${esc(r.route)} · ${r.slot}</p></td>
 <td>${r.roundNo}</td><td>${state(r.status)}<p>${esc(outcomes[r.verdict]||'')}</p></td><td>${r.firstMs==null||r.firstMs==='null'?'—':millis(+r.firstMs)}</td>
 <td>${r.votes}</td><td>${r.mixed?link('calls/'+(r.reused||r.id),'逐轮听评','ear','text')+link('trace/'+(r.reused||r.id),'时间轴','wave','text'):link('report/'+r.job,'返回任务')}</td></tr>`).join(''),'labTable'):empty('本页没有通话','清空筛选或先提交一次评测。',button('resetCalls','清空筛选')+link('new','新建评测'))}
 <div class="buttons pad"><span id="markCount">已选 ${marked.size} 通</span>${button('clearCalls','清空所选')+ (page?button('callsPage:prev','上一页'):'')+(data.length>40?button('callsPage:next','下一页'):'')}</div></section>`
 const downloadPage=main.querySelector('[data-act="exportCalls"]')
 downloadPage.disabled=!list.length
 guardList($('#callFilters').parentElement,list.map(r=>JSON.stringify([r.id,r.reused,r.roundNo,r.slot])),[downloadPage],{unit:'通'})
 const filters=$('#callFilters')
 if(context.edit?.path===location.hash){
  filters.querySelector('input').value=context.edit.q
  filters.querySelector('select').value=context.edit.kind
 }
 filters.oninput=()=>{context.edit={path:location.hash,q:filters.querySelector('input').value,kind:filters.querySelector('select').value}}
 filters.onsubmit=e=>{e.preventDefault();delete context.edit;q=e.target.querySelector('input').value;kind=e.target.querySelector('select').value;page=0;refresh()}
 main.querySelectorAll('[data-mark]').forEach(t=>t.onchange=()=>{t.checked?marked.add(t.dataset.mark):marked.delete(t.dataset.mark);context.marked=[...marked];$('#markCount').textContent='已选 '+marked.size+' 通'})
}
function refresh(changed=true){
 if(changed)history.replaceState({...history.state,visibleKeys:null},'')
 saveVisit(callRoute(),{page,state:kind},q)
 window.dispatchEvent(new Event('hashchange'))
}
actions.callsPage=k=>{page=k==='next'?page+1:Math.max(0,page-1);refresh()}
actions.resetCalls=()=>{page=0;q='';kind='';refresh()}
actions.clearCalls=()=>{marked.clear();app.workTab.data.marked=[];refresh(false)}
actions.exportCalls=()=>download('通话清单',[['序号','录音方式','线路','轮次','状态','首声 ms','复核次数'],...list.map((r,i)=>[i+1,r.mode,r.route,r.roundNo,r.status,r.firstMs,r.votes])],true)
actions.createBlind=()=>{
 if(!marked.size)throw new Error('请先勾选完整的通话')
 dialog('创建盲评组',`<form id="createPanel"><label>名称<input name="name" maxlength="120" required></label><p>${marked.size} 通，隐藏系统、批次与自动结论。听评人由本机使用者自行填写。</p><button class="primary">确认抽样</button></form>`)
 $('#createPanel').onsubmit=e=>{e.preventDefault();const name=e.target.elements.name.value;busy(e.submitter,async()=>{
  const {id}=await api('blind',{name,runs:[...marked]});marked.clear();app.workTab.data.marked=[];modal.close();go('blind/'+id)
 })}
}
export async function blind(id,part,rev){
 if(part){const [run,n]=part.split('~');return detail(run,id,+n||1,rev)}
 const data=await api(id?'blind/'+id:'blind')
 if(app.revision!==rev)return
 main.innerHTML=title('盲评与校准','独立听评后再核对分歧。统计按话轮计算，单人意见不计入一致率。',link('calls','从通话抽样','add','primary')+(id?link('blind','所有盲评组'):''))+
 (id?`<section class="panel pad"><h2>双人及以上一致 ${data.agreed} / ${data.total} · 末轮规则与人工一致 ${data.aligned} / ${data.known}</h2>
 <p>分歧项由复核人以“裁决”身份处理。此处的名字是本机标识，不验证身份。</p>
 ${rows(['序号','话轮','参与人数','结论',''],data.rows.map((r,i)=>`<tr><td>${i+1}</td><td>${r.turn}</td><td>${r.votes}</td><td>${esc(feedback[r.decision]||r.decision)}</td>
 <td>${link('blind/'+id+'/'+r.run+'~'+r.turn,r.decision==='分歧'?'复核分歧':'匿名复听','ear')}</td></tr>`).join(''),'labTable')}</section>`:
 data.length?data.map(x=>`<section class="panel pad spread"><b>${esc(x.title)}</b><span>${date(x.created)}</span>${link('blind/'+x.id,'进入盲评')}</section>`).join(''):empty('暂无新盲评组','在通话记录中勾选原声齐全的记录，创建盲评组。',link('calls','选择录音')))
}
async function detail(id,panel,n,rev){
 const view=app.workTab.data
 reviewer=view.reviewer||'听评人 1'
 const c=await api('calls/'+id+(panel?'?panel='+panel:''))
 if(rev!==app.revision)return
 const asr=!panel&&app.admin&&app.samples.some(s=>s.id===c.sample&&s.labelScope==='ASR')
 const local=!panel&&c.result?.events?.some(e=>e.type==='local.recognition')
 const check=asr?(await readRecognition([c.id],rev)).get(c.id):null
 if(rev!==app.revision)return
 const turns=c.turns||c.result?.turns||[]
 const track=turns.length?turns:[{turn:1}]
 const path=num=>panel?'blind/'+panel+'/'+id+'~'+num:'calls/'+id+'/'+num
 const from=panel?null:returnPoint()
 const focus=from?.queue||[],place=focus.indexOf(id)
 const back=from?link(from.from.slice(1),from.name,'back','secondary voiceReturn'):''
 const prior=c.history||[]
 main.innerHTML=title(panel?'匿名听评':c.title,panel?'请先按原声独立判断。':c.batch+' · '+c.slot+' · 第 '+c.roundNo+' 遍',
 panel?link('blind/'+panel,'返回盲评组'):back+(!local&&app.admin&&['USER','LIVE'].includes(c.source)&&c.caller&&c.assistant&&c.status==='DONE'?link('labels/from/'+c.id+'~'+n,'本轮转标注','add'):'')+(!local?link('hear/'+c.id,'独立裁判','ear'):'')+link('trace/'+c.id+'/'+n,'全链路时间轴','wave')+(from?.from.startsWith('#report/')?'':link('report/'+c.job,'任务报告'))+(from?.queue?'':link('calls','通话列表')))+
 `<section class="panel pad">${waveform(local?[{id:c.caller,name:'客户'}]:[{id:c.mixed,name:'合听'},{id:c.caller,name:'客户'},{id:c.assistant,name:'助手'}])}
 <div class="buttons gap">${!panel&&!local&&app.admin&&['USER','LIVE'].includes(c.source)&&c.caller&&c.assistant&&c.status==='DONE'?button('markCurrent','按播放位置标注','add','text'):''}${track.map(t=>link(path(t.turn),'话轮 '+t.turn,null,t.turn===n?'selected':'ghost')).join('')}
 ${!panel&&place>0?link('calls/'+focus[place-1],'上一通'):''}${!panel&&place>=0&&place<focus.length-1?link('calls/'+focus[place+1],'下一通'):''}</div></section>
 <div class="labGrid gap"><section class="panel pad"><h2>第 ${n} 轮 · ${asr?'原话识别':'参考'}</h2>
 ${asr?recognitionPair(check,c.result?.heard):`<p>${esc(c.expectations?.[n-1]||(n===track.length?c.expected:'')||'无预设短语，按原声判断')}</p>`}
 ${panel?'':`${asr?'':`<p>全通识别　${esc(c.result?.heard||'—')}</p><p>生成文字　${esc(c.result?.answer||'—')}</p>
 <p>本轮首声　${millis(track[n-1]?.waitMs)}</p>`}
 <details class="gap"><summary>事件与定位</summary><div class="scrollRows">${(c.result?.events||[]).map(e=>`<button class="text" data-seek="${e.ms}">${e.ms} ms · ${esc(e.type)}　${esc(e.text)}</button>`).join('')}</div></details>
 <h3 class="gap">听评修订记录</h3>${prior.map(v=>`<p>${date(v.created)} · 第 ${v.turnNo} 轮 · ${esc(v.reviewer)} · ${esc(feedback[v.verdict])} ${v.severe?'严重':''} ${esc(Object.values(v.grades).join(' / '))}　${esc(v.note)}</p>`).join('')||'暂无意见'}`}</section>
 <form id="voteForm" class="panel pad"><h2>听评意见</h2><div class="labGrid">
 <label>听评人<input value="${esc(reviewer)}" required maxlength="60" name="reviewer"></label>
 <label>内容结论<select name="verdict">${options(feedback,'UNKNOWN')}</select></label>
 ${Object.entries(grades).map(([k,v])=>`<label>${v}<select name="${k}">${options({'':'未打分',1:'1 很差',2:'2',3:'3 一般',4:'4',5:'5 很好'},'')}</select></label>`).join('')}
 </div><label>备注<textarea maxlength="800" name="note"></textarea></label>
 <label class="inline"><input type="checkbox" name="severe">标记严重错误</label>
 <div class="buttons"><button class="primary">保存本轮</button>${n<track.length?'<button value="next">保存并看下一轮</button>':''}</div></form></div>`
 bindWave(main).catch(fail)
 const audio=main.querySelector('audio')
 const requestMs=panel?null:new URLSearchParams(location.hash.split('?')[1]).get('ms')
 const initialMs=requestMs!=null&&/^\d{1,8}$/.test(requestMs)?Number(requestMs):null
 if(!panel&&app.admin&&app.trends&&c.status==='DONE'&&c.mixed&&audio){
  const fix=document.createElement('button')
  fix.type='button';fix.textContent='固定当前听点';fix.className='text'
  fix.onclick=()=>go('issues/'+c.job+'/'+c.id+'?turn='+n+'&ms='+Math.round(audio.currentTime*1000))
  main.querySelector('.waveform+.buttons').append(fix)
 }
 const mark=main.querySelector('[data-act="markCurrent"]')
 if(mark)mark.onclick=()=>go('labels/from/'+c.id+'~'+n+'~'+Math.round(audio.currentTime*1000))
 if(audio){audio.preload='metadata';audio.currentTime=initialMs==null?Math.max(0,((track[n-1]?.endMs||0)-900)/1000):initialMs/1000}
 main.querySelectorAll('[data-seek]').forEach(el=>el.onclick=()=>{audio.currentTime=Math.max(0,+el.dataset.seek/1000-.3);audio.play().catch(fail)})
 const form=$('#voteForm')
 let previous=0,loadedName='',draft,loadId=0
 async function load(){
  const name=form.elements.reviewer.value.trim(),ticket=++loadId
  draft?.detach();draft=null
  loadedName=''
  form.inert=true
  try{
   const v=panel?await api('calls/'+id+'/votes?'+new URLSearchParams({panel,reviewer:name,turn:n})):prior.find(h=>h.turnNo===n&&h.reviewer===name&&!h.panel)
   if(ticket!==loadId||!form.isConnected||form.elements.reviewer.value.trim()!==name)return
   previous=v?.id||0;loadedName=name
   for(const k of Object.keys(grades))form.elements[k].value=v?.grades?.[k]||''
   form.elements.note.value=v?.note||'';form.elements.severe.checked=!!v?.severe;form.elements.verdict.value=v?.verdict||'UNKNOWN'
   reviewer=name;view.reviewer=name
   draft=bindDraft(form,['vote',id,panel,n,name],['verdict','note','severe',...Object.keys(grades)],{version:previous})
  }finally{if(ticket===loadId)form.inert=false}
 }
 form.elements.reviewer.onchange=()=>busy(null,load)
 await load()
 form.onsubmit=e=>{
  e.preventDefault()
  const next=e.submitter.value==='next',data=new FormData(form)
  busy(e.submitter,async()=>{
   reviewer=data.get('reviewer').trim()
   if(!draft||reviewer!==loadedName)throw new Error('请等待该听评人的历史意见载入')
   const scores=Object.fromEntries(Object.keys(grades).filter(k=>data.get(k)).map(k=>[k,Number(data.get(k))]))
   form.inert=true
   try{
    await api('calls/'+c.id+'/votes',{turn:n,reviewer,panel,grades:scores,note:data.get('note'),severe:data.has('severe'),verdict:data.get('verdict'),previous})
    draft.clear()
    if(rev===app.revision){toast('本轮听评已保存');go(next?path(n+1):panel?'blind/'+panel:path(n))}
   }finally{form.inert=false}
  })
 }
}
