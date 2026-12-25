import {api,dialog,esc,fail,modal,toast} from '../../ui.js'
import {categories,machine,opinions,unique} from './data.js'
import {deck,player} from './player.js'

export const unheard=v=>v.scan.required&&!!v.scan.evidence&&!v.human

// 只暂存本轮选项。当前筛选可能受机器建议影响，遮住提示的复听不能替代独立盲审。
export function listen(calls,desk){
 const queue=unique(calls).filter(unheard).sort((a,b)=>a.id.localeCompare(b.id))
 const trial=desk.archive
 if(!queue.length){toast('当前范围没有待复听的通话');return}
 dialog(trial?'只听原声 · 只读体验':'只听原声 · 连续复听',`<form id="ansListen">
   <div class="spread"><strong role="status"></strong><button type="button" class="text" data-finish>结束并查看小结</button></div>
   <progress value="0" max="${queue.length}" aria-label="本次复听进度"></progress>
   <p>${trial?'本次选择仅用于对照，关闭后清除。':'仅包含本次筛选内尚未人工复核的通话。每通单独保存，已保存的意见可以在记录中修订。'}隐藏系统名称、转写和判断，顺序与清单无关。</p>
   ${deck}
   <fieldset><legend>这段回答回应了客户的问题吗？</legend>
   <div>${Object.entries(opinions).map(([key,value],i)=>`<label>
    <input type="radio" name="decision" value="${key}" required><kbd>${i+1}</kbd>${esc(value)}</label>`).join('')}</div></fieldset>
   ${trial?'':`<div class="ansWriter"><label>复核人<input required name="reviewer" maxlength="80" autocomplete="off" placeholder="姓名或工作代号" value="${esc(desk.reviewer)}"></label>
   <label>说明（选填）<input name="note" maxlength="800" autocomplete="off" placeholder="要复查的词或时间点"></label></div>`}
   <div class="buttons end"><small>数字键选结论，P 播放或暂停</small><button type="button" data-skip>跳过</button>
    <button class="primary" disabled>${trial?'选择并继续':'保存并继续'}</button></div>
 </form>`,'ansListen')
 const form=modal.querySelector('#ansListen'),audio=player(form.querySelector('.ansDeck'),trial)
 const submit=form.querySelector('.primary'),skip=form.querySelector('[data-skip]'),end=form.querySelector('[data-finish]')
 const radios=Array.from(form.querySelectorAll('input[type="radio"]')),progress=form.querySelector('progress')
 const live=()=>desk.alive()&&modal.open&&form.isConnected
 const answers=[]
 let pos=0,saving=false,conflict=false
 modal.addEventListener('close',()=>audio.stop(),{once:true})
 function sync(){
  for(const x of form.querySelectorAll('input'))x.disabled=saving||conflict&&x.type==='radio'
  skip.disabled=end.disabled=saving
  submit.disabled=saving||conflict||!form.elements.decision.value
 }
 function done(){
  if(saving||!live())return
  audio.stop()
  const matched=answers.filter(r=>r.auto&&r.choice!=='NO_AUDIO'),diff=matched.filter(r=>r.auto!==r.choice)
  dialog('本轮复听小结',`<section id="ansListenDone">
   <p class="hint">${trial?'只读体验 · 未写入任何记录':'已另存复听意见'} ${answers.length} 通，跳过 ${pos-answers.length} 通，剩余 ${queue.length-pos} 通。</p>
   <p>在有初筛且人工听到回答的 ${matched.length} 通中，${diff.length} 通分类不同。这里只对照本轮选择与主表初筛，不能用来估计准确率。</p>
   <div>${answers.map((r,i)=>`<article class="ansRecord"><b>${esc(r.v.pair.title)} · ${r.v.side}</b>
     <p>${trial?'本次选择':'人工'}　${esc(opinions[r.choice])}　 · 　初筛　${esc(categories[r.auto]||'无')}</p>
     <button type="button" data-find="${i}" class="text">查看双方证据</button></article>`).join('')}</div>
   <div class="buttons end"><button type="button" data-act="close">返回清单</button></div>
  </section>`,'wide')
  modal.querySelectorAll('[data-find]').forEach(b=>b.onclick=()=>{
   modal.close()
   if(desk.alive())desk.focus(answers[Number(b.dataset.find)].v)
  })
 }
 function show(){
  if(!live())return
  if(pos===queue.length)return done()
  conflict=false
  modal.querySelector('#error').hidden=true
  form.querySelector('[role="status"]').textContent=`第 ${pos+1} / ${queue.length} 通　·　${trial?'已选择':'已保存'} ${answers.length} 通`
  progress.value=pos
  for(const r of radios)r.checked=false
  if(!trial)form.elements.note.value=''
  audio.show({...queue[pos],side:''})
  sync()
  form.querySelector('[data-at=intro]').focus({preventScroll:true})
 }
 form.onchange=sync
 form.onkeydown=e=>{
  if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.target.closest('audio,select,input:not([type=radio])')||saving)return
  if(/^[1-6]$/.test(e.key)){
   e.preventDefault()
   const r=radios[+e.key-1]
   if(!r.disabled){r.checked=true;r.focus();sync()}
  }else if(e.code==='KeyP'&&!e.repeat){
   e.preventDefault();audio.toggle()
  }
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  if(saving||conflict||!live()||submit.disabled)return
  const v=queue[pos],data=Object.fromEntries(new FormData(form)),choice=data.decision
  if(!Object.hasOwn(opinions,choice))return
  if(!trial&&!data.reviewer.trim()){fail(new Error('请填写复核人'));return}
  saving=true;sync()
  try{
   if(!trial){
    await api('answers/review',{...data,version:v.reviews[0]?.version||0,run:v.id,evidence:v.scan.evidence,task:null,otherTask:null})
    if(!desk.alive())return
    desk.reviewer=data.reviewer
    // 已提交的意见不因后续清单读取失败而重复提交。
    await desk.reload([v]).catch(()=>toast('意见已保存，清单暂未更新，请稍后刷新'))
   }
   answers.push({v,choice,auto:machine(v)})
   pos++
  }catch(err){
   if(live()){
    conflict=err.status===409
    fail(conflict?new Error('复听记录或录音已变化，本次没有保存。可复制说明后跳过，返回清单刷新核对。'):err)
   }
   return
  }finally{saving=false;if(live())sync()}
  show()
 }
 skip.onclick=()=>{if(!saving){pos++;show()}}
 end.onclick=done
 show()
}
