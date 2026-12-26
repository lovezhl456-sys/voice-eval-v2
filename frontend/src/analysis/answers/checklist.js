import {esc,options} from '../../ui.js'

const coverage={'':'未单独记录',YES:'已回应',NO:'遗漏或答错',UNCLEAR:'听不清或无法判断'}
const details={...coverage,NA:'没有补充条件'}
export const checklistFields=`<details class="ansChecklist">
 <summary>记录问题对象、补充条件和听点（选填）</summary>
 <div class="labGrid"><label>问题对象<select data-subject>${options(coverage,'')}</select></label>
  <label>后半句或限定条件<select data-condition>${options(details,'')}</select></label></div>
 <label>复查要点<input data-point maxlength="200" autocomplete="off" placeholder="可带回标注，例如漏掉了截止日期。请勿填个人信息"></label>
 <div class="buttons"><button type="button" data-mark>记下当前听点</button>
  <output data-reading aria-live="polite"></output><button type="button" class="text" data-unmark hidden>清除听点</button></div>
</details>`

export function bindChecklist(form){
 const box=form.querySelector('.ansChecklist'),get=k=>box.querySelector('[data-'+k+']')
 const subject=get('subject'),condition=get('condition'),point=get('point')
 const sound=form.querySelector('audio'),mark=get('mark'),clear=get('unmark'),reading=get('reading')
 let cueMs=null
 function set(ms){
  cueMs=ms
  clear.hidden=ms==null
  reading.textContent=ms==null?'':'实播 '+ms+' ms'
 }
 mark.onclick=()=>{
  if(!sound.readyState||!Number.isFinite(sound.duration)){
   reading.textContent='请先加载录音再记录听点'
   return
  }
  set(Math.max(0,Math.min(Math.floor(sound.currentTime*1000),Math.ceil(sound.duration*1000)-1)))
 }
 clear.onclick=()=>set(null)
 return {
  restore(fields){
   subject.value=fields.subject;condition.value=fields.condition;point.value=fields.point
   set(fields.cueMs);box.open=!!(fields.subject||fields.condition||fields.point||fields.cueMs!=null)
  },
  reset(){subject.value=condition.value=point.value='';set(null);box.open=false},
  value(){return {subject:subject.value,condition:condition.value,point:point.value.trim(),cueMs}}
 }
}

export function explain(check){
 if(!check)return ''
 return [check.subject&&'对象 '+coverage[check.subject],check.condition&&'补充条件 '+details[check.condition],
  check.point&&'要点 '+esc(check.point),check.cueMs!=null&&'实播 '+check.cueMs+' ms'].filter(Boolean).join(' · ')
}
