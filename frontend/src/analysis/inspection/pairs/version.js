import {api,esc} from '../../../ui.js'
import {decisions,playback} from '../data.js'
import {activePoint,semanticRef} from './facts.js'
import {requirements} from '../feedback/forms.js'
import {approve,reload} from './save.js'
import {choose} from './edits.js'

export async function versions(s,host,live){
 const {c,pin}=activePoint(s)
 const states=await api('inspections/read',{ids:[pin.run],measure:true,detail:true})
 if(!live())return
 const d=states[0]
 if(states.length!==1||d.run!==pin.run||d.stamp!==pin.stamp||d.job!==c.origin||d.sample!==c.item.row.sample)
  throw Error('原始投递或证据已变化，请重新核对。')
 const prior=d.opinions.filter(x=>x.turn===pin.turn)
 const rules=d.rubrics.filter(x=>x.turn===pin.turn)
 host.innerHTML='<h4>本轮历史 · 意见 '+prior.length+' 份，要点 '+rules.length+' 版</h4>'+
  prior.map(x=>`<p data-version="${x.revision}">意见 v${x.revision} · ${esc(x.value.reviewer)} · ${esc(x.moment)} · 要点 v${x.value.rubricVersion}
  · ${esc(decisions[x.value.outcome])} · ${esc(playback[x.value.playback]||'完整性待核')} · ${esc(x.value.reason)}</p>`).join('')+
  rules.map(x=>'<details><summary>要点 v'+x.revision+' · '+esc(x.moment)+'</summary>'+requirements(x.value)+'</details>').join('')
}
// 只在同一标注版本、同一原选区内供用户对照。草稿和核准签字分开，签字总要重新确认。
export async function rereadSemantic(s,live){
 const old=s.rows.get(s.n).source
 const previous={fields:Object.fromEntries(new FormData(s.box.querySelector('#semReview'))),
  rule:activePoint(s).t.rule?.revision||0,approved:old.approved}
 if(!await reload(s,'conflict',live)||!live())return
 const x=s.rows.get(s.n).source
 if(x?.state!=='CURRENT'||x.pin.key!==old.pin.key||x.pin.version!==old.pin.version||
    x.pin.id!==old.pin.id||x.pin.index!==old.pin.index)
  throw Error('原选区已变化。请核对原输入并返回本题，不能向不同选区载入。')
 await semantic(s,live,previous)
}
export async function semantic(s,live,previous){
 const x=s.rows.get(s.n).source
 const reference=semanticRef(x)
 const [row,{review},{releaseListen}]=await Promise.all([api('labels/semantic/linked',reference),
  import('../../../labeling/semantic/review.js'),import('../../../labeling/listen.js')])
 if(!live())return
 if(!row.source.reply||row.source.linked!==x.sample||row.source.pin.key!==x.pin.key||
   row.source.pin.id!==x.pin.id||row.source.pin.version!==x.pin.version||row.source.pin.index!==x.pin.index||
   row.active.revision!==(activePoint(s).t.rule?.revision||0)||(row.versions[0]?.revision||0)!==x.approved||
   (row.task?.attempt??null)!==x.attempt)throw Error('原标注、草稿或人工要点已更新。请核对最新依据。')
 s.reset()
 s.semanticSaved=false
 s.dispose=releaseListen
 s.box.innerHTML='<div class="pr-back"><b>第 '+s.n+' 题 · 第 '+s.turn+' 轮 · 只核准原用例</b> <small>未核准草稿不计入人工确认。</small></div><div class="pr-semantic"></div>'
 const host=s.box.querySelector('.pr-semantic')
 review(host,row,{
  alive:s.alive,dirty:value=>{s.semanticDirty=value},
  confirm:(data,button)=>s.run(button,guard=>approve(s,reference,data,guard),true)
 })
 if(previous){
  const form=host.querySelector('#semReview')
  const diff=['语义 v'+previous.approved+' → v'+x.approved,
   '要点 v'+previous.rule+' → v'+row.active.revision,'请核对当前内容。恢复后需重新签字']
  choose(form,previous.fields,diff,()=>form.dispatchEvent(new Event('input')),()=>{s.semanticDirty=false})
 }
 host.querySelector('[data-pair=return]').focus({preventScroll:true})
}
