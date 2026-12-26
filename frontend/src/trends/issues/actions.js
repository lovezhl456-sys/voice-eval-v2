import {esc,api,modal,dialog,button,busy,options,toast,requestId,link,outcomes} from '../../ui.js'
import {actionNames,symptom,point,label} from './views.js'
import {same,candidates} from './data.js'
import {retrySelected} from '../../analysis/findings.js'

const original=r=>r&&!r.reference&&['DONE','FAILED'].includes(r.status)
const choices=(items,text)=>Object.fromEntries(items.map(i=>[i.id,text(i)]))
const endpoint='issues/events'
export function change(action,run,card,data,focus,update){
 const {byId,cards}=data
 const eligible=c=>!c.merged&&c.state!=='已撤销'&&c.links.every(p=>byId.has(p.run))&&same(run,byId.get(c.links[0].run))
 const linkable=action==='LINK'&&cards.filter(c=>eligible(c)&&c!==card&&!c.links.some(p=>p.run===run.id)&&
   (c.symptom==='MANUAL'||run.symptoms.includes(c.symptom)))
 const merging=action==='MERGE'&&cards.filter(c=>eligible(c)&&c!==card&&c.symptom===card?.symptom)
 const title=['SPLIT','CORRECT','OPEN'].includes(action)
 const create=action==='OPEN',checking=action==='VERIFY'
 const pin=card?.links.find(p=>p.run===run.id)
 const turn=pin?.turn||focus?.turn||1,ms=pin?pin.ms:focus?.ms??run.cue
 const selected=focus?.symptom||run.symptoms[0]||'MANUAL'
 if(!original(run))throw new Error('请选择有原始证据的通话')
 if(action==='LINK'&&!linkable.length)throw new Error('未找到同一条件、相同症状且尚未关联的记录，可先单独确认问题')
 if(action==='MERGE'&&!merging.length)throw new Error('没有其他同条件、同症状的问题可合并')
 const checks=checking?candidates(run,card,data):[]
 if(checking&&!checks.length)throw new Error('未找到之后同条件、同题同遍的新采达标记录。可先起草复测，或切回全库查看。')
 const targets=action==='LINK'?linkable:merging
 const destination=['LINK','MERGE'].includes(action)
 const corrected=action==='CORRECT'
 dialog(actionNames[action],`<form id="issueForm" class="issueForm">
  <p>${esc(label(run))}</p>
  ${create?'<label>症状<select name="symptom">'+options(Object.fromEntries([...run.symptoms,'MANUAL'].map(s=>[s,symptom(s)])),selected)+'</select></label>':''}
  ${title?'<label>问题名称<input required name="title" maxlength="100" value="'+esc((card?.title||symptom(selected)+' · '+run.question).slice(0,100))+'"></label>':''}
  ${destination?'<label>关联问题<select name="target">'+options(choices(targets,c=>c.title+' · '+c.id.slice(0,6)))+'</select></label>':''}
  ${checking?'<label>新采记录<select name="check">'+options(choices(checks,r=>label(r)+' · '+r.at.slice(0,16)))+'</select></label><p id="issueCheck"></p>'+
   '<label class="inline"><input type="checkbox" required>已核对新采证据，确认对应问题已解决</label>':''}
  ${create||corrected||action==='LINK'?`<div class="issuePair"><label>话轮<input name="turn" type="number" required min="1" max="${run.turns}" value="${turn}"></label>
    ${run.duration?'<label>录音听点（毫秒）<input name="ms" type="number" min="0" max="'+(run.duration-1)+'" value="'+(ms??'')+'"></label>':'<p>没有可固定的混音位置</p>'}</div>`:''}
  <label>依据或处置说明<input required name="note" autofocus maxlength="600" placeholder="记录症状和听到的事实，避免填写个人信息"></label>
  <p class="small">只追加问题记录，保留原判和历次关联。不会发送音频或启动复测。</p>
  <div class="buttons end">${button('close','取消')}<button class="primary">${actionNames[action]}</button></div></form>`)
 const form=modal.querySelector('#issueForm')
 const f=form.elements
 if(checking){
  const preview=()=>{
   const c=byId.get(f.check.value)
   form.querySelector('[type=checkbox]').checked=false
   form.querySelector('#issueCheck').innerHTML=link(point(c),c.duration?'复听新采通话':'核对新采证据','ear','text')+
    esc(outcomes[c.verdict]||c.verdict)+' · '+esc(c.version)
  }
  f.check.onchange=preview;preview()
 }
 let request='',fingerprint=''
 form.onsubmit=event=>{
  event.preventDefault()
  busy(event.submitter,async()=>{
   const target=destination?targets.find(c=>c.id===f.target.value):null
   const current=action==='LINK'?target:card
   const body={action,issue:current?.id,version:current?.version||0,
    other:action==='MERGE'?target.id:null,otherVersion:action==='MERGE'?target.version:0,
    run:checking?f.check.value:run.id,source:checking?run.id:null,turn:+f.turn?.value||1,ms:f.ms?.value?+f.ms.value:null,
    title:f.title?.value.trim(),symptom:f.symptom?.value,note:f.note.value.trim()}
   const key=JSON.stringify(body)
   if(key!==fingerprint){request=requestId();fingerprint=key}
   await api(endpoint,{...body,requestId:request})
   if(!form.isConnected)return
   modal.close();toast('已追加记录')
   await update(action==='OPEN'||action==='SPLIT'?request:action==='MERGE'?target.id:current.id)
  })
 }
}
export function retry(runs,fresh){
 if(!runs.length)throw new Error('请先选择原始题次')
 const r=runs[0]
 if(runs.some(v=>!original(v)||v.job!==r.job||v.slot!==r.slot))throw new Error('每份复测草稿须来自同一批次、同一版本的原始通话')
 return retrySelected({line:{job:r.job,slot:r.slot},index:0,system:r.scope.family+' · '+r.version},
  runs.map(v=>({calls:[v],title:v.question,round:v.round})),fresh)
}
