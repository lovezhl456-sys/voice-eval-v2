import {esc} from '../../../ui.js'
import {dimensions,decisions,playback,ratings} from '../data.js'
import {option} from '../format.js'

const select=(dict,v)=>Object.entries(dict).map(([id,label])=>option(id,label,v)).join('')
export const expected={intent:'最终意图',subject:'应答对象',conditions:'有效条件',withdrawn:'已撤回条件',key:'关键结果',forbidden:'禁止行为'}
export function requirements(v){
 return '<div class="ix-rubric">'+Object.entries(expected).filter(([k])=>v[k]).map(([k,n])=>'<p><b>'+n+'</b> '+esc(v[k])+'</p>').join('')+'<small>'+(v.allowClarify?'允许必要澄清':'未标明允许澄清')+'</small></div>'
}
export function rubric(t,paired=false){
 const v=t.rule?.value||{}
 return '<details class="ix-details" id="ixRule"><summary>同题核对要点 · '+(t.rule?'v'+t.rule.revision:'尚未定义')+'</summary>'+
 '<p>只供工作台人工核对，不传给被测系统或模型。修订后原复核意见保留，需重新核准。</p>'+
 '<form id="ixRuleForm" autocomplete="off">'+Object.entries(expected).map(([k,name],i)=>'<label>'+name+'<input name="'+k+'" value="'+esc(v[k])+'" maxlength="'+[150,120,240,240,140,240][i]+'"'+(!i?' required':'')+'></label>').join('')+
 '<label class="ix-allow"><input type="checkbox" name="allowClarify" '+(v.allowClarify?'checked':'')+'>允许必要澄清</label>'+
 (paired&&t.rule?'<label class="ix-allow"><input type="checkbox" name="append" required>保留原要点 v'+t.rule.revision+'，另存新修订。两侧旧意见需重核</label>':'')+
 '<button type="submit">保存为新修订</button></form></details>'
}
export function form(t,blind,actions){
 const h=blind?null:t.h,v=t.rule?.value
 const fixed=h?.ratings||{}
 const dict=t.needsAnswer?Object.fromEntries(Object.entries(decisions).filter(([key])=>{
  if(!actions)return key!=='HOLD'
  return t.voiceMs==null?['UNKNOWN','NO_AUDIO'].includes(key):!['HOLD','NO_AUDIO'].includes(key)
 })):
   {HOLD:decisions.HOLD,UNKNOWN:decisions.UNKNOWN,GENERAL:decisions.GENERAL}
 return '<form autocomplete="off" id="'+(actions?'pairOpinion':'ixOpinion')+'">'+(!actions&&v?requirements(v):'')+
 '<div class="ix-fields"><label>本轮意见<select name="outcome">'+select(dict,h?.outcome||'UNKNOWN')+'</select></label>'+
 '<label>听到的完整性<select name="playback">'+select(t.voiceMs==null?{NONE:playback.NONE,UNKNOWN:playback.UNKNOWN}:{COMPLETE:playback.COMPLETE,CUT:playback.CUT,UNKNOWN:playback.UNKNOWN},h?.playback||'UNKNOWN')+'</select></label>'+
 '<label>复核人<input name="reviewer"  required maxlength="50" value="'+esc(h?.reviewer||'')+'" placeholder="姓名或代号"></label></div>'+
 (t.needsAnswer?'<div class="ix-dim">'+Object.entries(dimensions).map(([k,name])=>'<label>'+name+
  '<select name="'+k+'">'+select(ratings,fixed[k]||(['intent','subject','coverage'].includes(k)?'UNKNOWN':'NA'))+'</select></label>').join('')+'</div>'+
 '<div class="ix-fields">'+[['usefulMs','有效内容起点'],['keyMs','关键结果起点']].map(([k,n])=>
  '<label>'+n+'（ms）<span class="ix-pick"><input type="number" min="0" max="'+(t.stop-1)+'" name="'+k+'" placeholder="未确认" value="'+(h?.[k]??'')+'"'+(actions&&t.voiceMs==null?' disabled':'')+'><button type="button" data-stamp="'+k+'"'+(actions&&t.voiceMs==null?' disabled':'')+'>记下当前位置</button></span></label>').join('')+'</div>':'')+
 '<label>复核依据<input name="reason" maxlength="360" value="'+esc(h?.reason)+'" placeholder="如有遗漏，请记录对象、条件和实际播出内容"></label>'+
 (actions||'<div class="ix-under"><button class="primary" type="submit">保存复核意见</button><small>完整性可保留待核。未确认的听点留空，不改原判或正式盲评票。</small></div>')+'</form>'
}

export function readRule(f){
 const {append,...value}=Object.fromEntries(new FormData(f))
 value.allowClarify=f.elements.allowClarify.checked
 return value
}
export function decision(f,t,sampleGroup,started){
  const v=Object.fromEntries(new FormData(f))
  const value={outcome:v.outcome,playback:v.playback,ratings:Object.fromEntries(Object.keys(dimensions).map(k=>[k,v[k]||'NA'])),
   reason:v.reason,reviewer:v.reviewer,rubricVersion:t.rule?.revision||0,sampleGroup,
   seconds:Math.min(3600,Math.round((performance.now()-started)/1000))}
  for(const k of ['usefulMs','keyMs'])value[k]=v[k]?Number(v[k]):null
  return value
}
