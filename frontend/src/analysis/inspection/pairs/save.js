import {api} from '../../../ui.js'
import {decision,readRule} from '../feedback/forms.js'
import {resolve} from '../range/selection.js'
import {remember} from '../range/route.js'
import {editKey} from './edits.js'
import {activePoint,readLinks,rebuild} from './facts.js'

const sameValue=(value,expected)=>Object.entries(expected).every(([k,v])=>{
 if(v&&typeof v==='object')return !!value?.[k]&&sameValue(value[k],v)
 return typeof v==='string'?(value?.[k]??'').trim()===v.trim():value?.[k]===v
})
function match(after,request,rule){
 const actual=rule?after.t.rule:after.t.last
 return actual?.revision===request.version+1&&after.c.run.id===request.run&&after.c.state.stamp===request.stamp&&
  actual.turn===request.turn&&sameValue(actual.value,rule?request.rubric:request.value)&&
  (rule||(after.t.rule?.revision||0)===request.value.rubricVersion&&
    (actual.source||'')===request.source&&(actual.judge||'')===request.judge&&
    after.source===request.source&&after.judge===request.judge)
}
function adopt(s){
 const r=resolve(s.ctx)
 // 自己的写入只更新原题的修订。其他成员改变或名单漂移仍交回原报告的差异检查。
 if(!r.delta||!r.delta.added.length&&!r.delta.removed.length&&!r.delta.order&&!r.delta.version&&
  r.delta.changed.every(n=>s.ctx.view.rows[n-1].row.sample===s.rows.get(s.n).item.row.sample)){
  s.ctx.expected=r.snapshot;remember(s.ctx)
 }
}
export async function reload(s,kind,live){
 const current=s.rows.get(s.n)
 const rule=kind!=='opinion'
 const calls=rule?current.item.cells.filter(c=>c.done):[activePoint(s).c]
 if(!await s.ctx.update(calls,true,kind,live)||!live())return false
 s.redraw=true
 if(kind==='semantic'||kind==='conflict'){
  const next=await readLinks([current.item],live)
  if(!live())return false
  for(const [sample,source]of next.sources)s.links.sources.set(sample,source)
 }
 rebuild(s)
 return true
}
export async function refreshCurrent(s,live){
 const pending=s.unverified
 if(!await reload(s,'conflict',live))return
 const after=activePoint(s)
 if(pending&&pending.run===after.c.run.id&&pending.turn===s.turn){
  const rule=!!pending.rubric
  if(match(after,pending,rule)){
   s.edits.delete(editKey(s,rule))
   s.message='已读回这次保存。请核对当前版本，无需重复提交。'
   adopt(s)
  }else s.message='已读回最新依据，未重发。请核对原输入和现有修订。'
  s.unverified=null
 }else s.message='已读回当前题两侧的最新依据。'
 s.render()
}
async function write(s,request,rule,live){
 const version=await api('inspections/'+(rule?'rubric':'review'),request)
 if(!live())return false
 s.unverified=request
 if(version!==request.version+1)throw Error('保存回执版本不符，请核对后继续。')
 if(!await reload(s,rule?'rule':'opinion',live))return false
 if(!match(activePoint(s),request,rule))throw Error('当前读回版本、定位或意见与本次提交不同，请核对最新依据。')
 s.edits.delete(editKey(s,rule));s.unverified=null
 adopt(s)
 return true
}
export async function submit(s,form,action,live){
 const rule=form.id==='ixRuleForm'
 const {c,pin,t,source,judge}=activePoint(s)
 if(!rule&&s.edits.has(editKey(s,true)))throw Error('本轮要点正在修改，请先保存要点或放弃修改。')
 const request=rule?{...pin,version:t.rule?.revision||0,rubric:readRule(form)}:
  {...pin,version:t.last?.revision||0,source,judge,value:decision(form,t,'MANUAL',s.started)}
 try{
  if(!await write(s,request,rule,live))return
 }catch(e){
  if(e.offline||e.status>=500||e.status===409||/已变化|已更新|发生变化|已变更|签名|不符/.test(e.message))s.unverified=request
  throw e
 }
 s.message=rule?'要点 v'+(request.version+1)+' 已读回。旧意见保留，请按当前版本逐侧核对。':
  c.side+' 侧意见 v'+(request.version+1)+' 已保存并读回（第 '+s.n+' 题，第 '+s.turn+' 轮）。'
 if(!rule&&action==='other')s.side=c.k==='a'?'b':'a'
 if(!rule&&action==='next'){
  if(!s.edits.size)return s.advance(1)
  s.message+='本题另有未保存的修改，请先核对。'
 }
 s.started=performance.now()
 s.render()
}
export async function approve(s,reference,approval,live){
 const out=await api('labels/semantic/confirm',{reference,approval})
 if(!live())return
 s.semanticSaved=true
 if(!out.reused||out.sample!==reference.sample||out.revision!==approval.revision+1||
   out.rubric!==approval.rubric+1)throw Error('核准回执与原题不一致，请重新读取。')
 if(!await reload(s,'semantic',live))return
 const row=s.rows.get(s.n)
 if(row.source?.approved!==out.revision||row.source.rubric!==out.rubric||
  row.source.pin?.key!==reference.pin.key||activePoint(s).t.rule?.revision!==out.rubric)
  throw Error('要点已变化，请重新核对。')
 adopt(s)
 s.semanticDirty=false;s.message='已复用原题，核准语义 v'+out.revision+'，读回要点 v'+out.rubric+'。'
 s.render()
}
