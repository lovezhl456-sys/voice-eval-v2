import {app,empty,esc,go,link,options,toast} from '../../ui.js'
import {returnPoint} from '../../shared/position.js'
import {btn,buildText,get,head,listen,notice,path,queue,stamp,submit,to,valid} from '../ui.js'
import {modes} from '../labels.js'
import {deltaView} from './difference.js'
import {summary} from './evidence.js'
import {timeline} from './timeline.js'
import {control,players} from './listen.js'
import {schedule} from '../plan.js'

const load=id=>get('runs/'+id+'/review')
function compareTools(history,current,prior){
 const refs=[prior?.entry,...history].filter(r=>r?.bytes&&r.id!==current.id)
 const label=r=>stamp(r)+' · '+modes[r.mode]+' · '+buildText(r.build)+' · '+r.id.slice(0,7)
 const opts={'':'单侧查看',...Object.fromEntries(refs.map(r=>[r.id,label(r)]))}
 return `<form class="mr-filters mr-choose"><label>参考侧 · 对照本次投递<select name="left">${options(opts,prior?.entry.id||'')}</select></label>
  <button type="submit">对照过程</button>${btn('older','更早投递','secondary')}${prior?btn('pin','保存对照'):''}</form>`
}
function tools(ctx,value){
 const {entry:r,access:a}=value
 const from=returnPoint()
 const back=from?link(from.from.slice(1),from.name,'back','secondary voiceReturn'):
  link('report/mr-'+r.job+'/all?vs='+r.column,'原报告','back')
 const trace=ctx.single?'':link('trace/mr-'+r.id+'/1?vs='+r.column,'单通时间轴')
 let original=''
 if(a.restorable&&r.mode==='LOOP')original=btn('derive','从实到记录创建场景','primary')
 if(a.restorable&&r.mode==='VIRTUAL')original=btn('repeat','原样重放','primary')
 const freeze=a.restorable?to('freeze','固定为回归','','secondary',{scene:r.scene,run:r.id}):''
 return `<section class="panel">${head(ctx.single?'实测与录音依据':'重放原投递',
  '原任务 '+r.job.slice(0,10)+' · 投递 '+r.id.slice(0,10)+' · '+stamp(r),back+trace)}
  <div class="buttons">${original}${a.restorable?to('copy','创建变体',r.scene):to('new','另建合成假设')}
  ${to('scene','原计划',r.scene,'text')}${freeze}${to('job','查看任务',r.job,'text')}
  ${btn('file:'+r.scene,'下载原合成输入','text')}</div>
  <div data-switch></div>
  </section>`
}
function switcher(ctx,batch){
 const options=batch.rows.filter(r=>r.summary)
 if(options.length<2)return
 const dom=ctx.body.querySelector('[data-switch]')
 dom.innerHTML='<label>切换原投递<select name="delivery">'+options.map(row=>'<option value="'+row.id+'" '+(row.id===ctx.id?'selected':'')+'>'+esc(stamp(row))+'</option>').join('')+'</select></label>'
 dom.querySelector('select').onchange=e=>{
  const dest=options.find(r=>r.id===e.currentTarget.value)
  if(!dest||!ctx.live())return
  ctx.body.innerHTML=head('读取原投递',stamp(dest))
  go(ctx.single?'trace/mr-'+dest.id+'/1?vs='+dest.column:path('run',dest.id,{vs:dest.column}))
 }
}
export async function render(ctx){
 const {id,body}=ctx
 const pick=ctx.params.get('left')
 const left=valid(pick)&&pick!==id?pick:null
 const [value,prior,history]=await Promise.all([load(id),left?load(left):null,get('runs')])
 if(!ctx.live())return
 const {entry:r,detail:d,access:a}=value
 if(!r.summary){
  body.innerHTML=empty('这次投递没有可核对的结果',r.note||'请查看任务状态。',to('job','查看任务',r.job))
  return
 }
 const [batch,diff]=await Promise.all([get('jobs/'+r.job),prior?.detail&&d&&a.playable&&prior.access.playable?
  get('compare?left='+left+'&right='+id):null])
 if(!ctx.live())return
 const actual=diff?[prior,value]:[value]
 const eligible=a.playable&&d?.steps.length&&d.steps[0].seq===1
 const issue=app.trends&&eligible?'<div class="mr-foot"><a data-issue class="btn secondary" href="#issues/all">从听点进入问题追踪</a> 实验仅供排查。选择原问题并确认后才会追加处置。</div>':''
 body.innerHTML=tools(ctx,value)+
  '<section class="panel">'+(eligible?compareTools(history,r,prior):'')+
  (prior&&!diff?notice('参考侧或当前侧缺少过程或音轨，不能做完整对照。','warn'):'')+
  '<div class="mr-columns">'+actual.map((row,i)=>summary(row,actual.length>1?i:null)).join('')+'</div></section>'+
  deltaView(diff)+'<div data-timeline></div>'+issue+
  (d?'<section class="panel">'+head('输入与异常计划','原始计划与实到记录分开。未实际接收的包不自动补入。')+schedule(d.plan)+'</section>':'')
 switcher(ctx,batch)
 const form=body.querySelector('.mr-choose')
 if(form)form.onsubmit=e=>{e.preventDefault();go(path('run',id,{left:form.elements.left.value}))}
 let older=0,move
 if(eligible)move=timeline(ctx,actual,diff)
 else if(a.playable){
  body.querySelector('[data-timeline]').innerHTML='<section class="panel">'+notice('没有连续可定位的操作前缀，保留合成录音复听。','warn')+control(0,'复听原轨')+'</section>'
  const audio=players(ctx,[value],()=>{})
  move=action=>audio.play(0,0,action.startsWith('range')?60000:2000)
 }
 const track=body.querySelector('[data-issue]')
 if(track)track.onclick=()=>{
  const f=Number(body.querySelector('[data-seek]')?.value)||0
  track.href='#issues/all/media?take='+id+'&frame='+f
 }
 listen(ctx,async action=>{
  if(action==='older'){
   const page=await get('runs?page='+(older+1))
   if(!ctx.live())return
   older++
   for(const row of page)if(row.bytes&&row.id!==id&&!Array.from(form.elements.left.options).some(o=>o.value===row.id)){
    form.elements.left.add(new Option(stamp(row)+' · '+modes[row.mode]+' · '+buildText(row.build)+' · '+row.id.slice(0,7),row.id))
   }
   if(page.length<40)form.querySelector('[data-mr=older]').hidden=true
   toast(page.length?'已加载更早的投递':'已到最后一页')
  }else if(action==='derive'){
   const record=await submit(ctx,'derive',{title:(r.title.slice(0,88)+' · 实到 '+r.column+' 第 '+r.round+' 遍'),run:id})
   if(ctx.live())go(path('scene',record.id))
  }else if(action==='repeat')await queue(ctx,{scenes:[r.scene]})
  else if(action==='pin'){
   const record=await submit(ctx,'comparisons',{left,right:id})
   if(ctx.live()&&record)toast('已保存两侧修订、证据指纹和首差')
  }else await move?.(action)
 })
}
