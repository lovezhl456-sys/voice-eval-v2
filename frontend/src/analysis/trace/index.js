import {bindCapture} from '../playout/panel.js'
import {api,app,main,link,empty} from '../../ui.js'
import {extract,diagnosis,eventAt,isVoice} from './events.js'
import {peerTools,texts} from './listening.js'
import {bindPlot} from './plot.js'
import {evidence,eventList} from './inspector.js'
import {traceView} from './view.js'
import {attachTelephone} from '../telephony/panel.js'

let release
export function leaveTrace(){release?.();release=null}

function matches(e,stage,turn,generation){
 if(turn&&turn!=='t'+e.turn)return false
 if(generation&&generation!=='g'+e.generation)return false
 if(stage==='original')return true
 if(stage==='all')return !e.supplement
 if(stage==='abnormal')return e.withdrawn||['cancelled','failed','late','truncated'].includes(e.status)
 return stage===e.stage
}

function bindIssue(root,c,num,player,current){
 if(!app.admin||!app.trends||c.status!=='DONE'||!c.mixed||['DEMO','LIVE'].includes(c.source))return
 root.querySelector('#traceFix').innerHTML='<button id="traceIssue" class="primary">固定当前听点</button><small>先核对问题，再保存</small>'
 root.querySelector('#traceIssue').onclick=()=>{
  const turn=current()?.turn||num
  const ms=Math.min(player.position(),Math.max(0,(c.result?.durationMs||1)-1))
  location.hash='issues/'+c.job+'/'+c.id+'?turn='+turn+'&ms='+ms
 }
}

// 列表节点只在筛选变化时重建。播放期间二分定位事件，只更新离开和进入的两个节点。
function bindEvents(root,c,points,begin,initial,speed){
 const find=s=>root.querySelector(s)
 const stage=find('#traceStage'),turn=find('#traceTurn'),gen=find('#traceGen')
 const list=find('#traceList'),follow=find('#traceFollow'),audio=find('audio')
 const rows=new Map()
 let active=null,timed=[],following=true,lastMs=0

 function setFollow(value){
  if(value===following)return
  following=value
  follow.setAttribute('aria-pressed',String(value))
  follow.textContent=value?'跟随播放':'已固定事件'
 }
 function display(event,scroll=false){
  const id=event?.id??-1
  if(active===id)return
  rows.get(active)?.setAttribute('aria-pressed','false')
  active=id
  const focus=rows.get(id)
  focus?.setAttribute('aria-pressed','true')
  if(focus&&scroll)list.scrollTop=focus.offsetTop-list.clientHeight/2
  find('#traceEvidence').innerHTML=evidence(event)
  player.select(id)
 }
 function change(){
  const filters=[stage.value,turn.value,gen.value]
  const shown=points.filter(e=>matches(e,...filters))
  timed=shown.filter(e=>Number.isFinite(e.ms))
  list.innerHTML=eventList(shown,active)
  rows.clear()
  for(const row of list.querySelectorAll('[data-evt]'))rows.set(+row.dataset.evt,row)
  find('#traceTotal').textContent=shown.length+' / '+points.length
  if(!rows.has(active))display(shown[0])
 }
 function reset(original=false){
  stage.value=original?'original':'all'
  turn.value='';gen.value=''
  change()
 }
 function select(id,play){
  const selected=points[id]
  if(!selected)return
  if(!rows.has(id))reset(selected.supplement)
  setFollow(false)
  display(selected,true)
  if(selected.ms!=null)player.set(Math.max(0,selected.ms-(play?300:0)),play)
 }
 function update(at){
  lastMs=at
  if(!following)return
  const event=eventAt(timed,at)
  if(event&&event.id!==active)display(event,!audio?.paused)
 }

 const player=bindPlot(root,c,points,select,update)
 change()
 const chosen=begin==null?initial:eventAt(timed,begin)
 player.set(begin??chosen?.ms??0)
 if(chosen)display(chosen,true)
 if(audio&&['0.75','1','1.25','1.5','2'].includes(speed)){
  find('#traceRate').value=speed
  audio.playbackRate=Number(speed)
 }
 for(const button of root.querySelectorAll('[data-jump]'))button.onclick=()=>select(+button.dataset.jump,true)
 for(const filter of [stage,turn,gen])filter.onchange=()=>{setFollow(false);change()}
 find('#traceReset').onclick=()=>{reset();setFollow(true);update(lastMs)}
 follow.onclick=()=>{setFollow(!following);if(following)update(lastMs)}
 list.onclick=e=>{
  const row=e.target.closest('[data-evt]')
  if(row)select(+row.dataset.evt,true)
 }
 return {player,current:()=>points[active]}
}

export async function trace(id,section,rev){
 if(/^mr-[a-f0-9]{32}$/.test(id)){
  if(!app.admin){main.innerHTML=empty('需要管理权限','请先核对本机管理授权。');return}
  const screen=await import('../../replay/index.js')
  if(app.revision===rev)await screen.single(id.slice(3),section,rev)
  return
 }
 if(!/^[\w-]{1,64}$/.test(id||'')){
  main.innerHTML=empty('从一通录音开始','在通话记录或报告里选择时间轴。',link('calls','选择通话'))
  return
 }
 const c=await api('calls/'+id)
 if(app.revision!==rev)return
 const result=c.result||{},points=extract(result)
 const info=diagnosis(result,points),first=points.find(isVoice)
 const query=new URLSearchParams(location.hash.split('?')[1])
 const requested=query.get('ms')
 const num=Number(section?.split('?')[0])||1
 const segment=result.turns?.find(t=>t.turn===num)
 const startOfTurn=num>1&&segment?Math.max(0,segment.endMs-900):null
 const begin=/^\d{1,8}$/.test(requested)?Number(requested):startOfTurn
 const answer=app.admin&&app.samples.some(s=>s.id===c.sample&&['WAIT_REPLY','REPLY'].includes(s.labelScope))
 main.innerHTML=traceView(c,{num,segment,points,info,first,answer})
 const root=main.querySelector('.tracePage')
 const alive=()=>app.revision===rev&&root.isConnected
 const saved=app.workTab.data.trace
 const {player,current}=bindEvents(root,c,points,saved?.position??begin,points[info.at]||first,saved?.rate??query.get('rate'))
 const selectors=['traceStage','traceTurn','traceGen','traceZoom','traceChannel','traceRate']
 const view=app.workTab.data
 function remember(){
  view.trace={position:player.position(),rate:root.querySelector('#traceRate').value,
    filters:Object.fromEntries(selectors.map(id=>[id,root.querySelector('#'+id).value]))}
 }
 if(saved?.filters)for(const key of selectors){
  const el=root.querySelector('#'+key),value=saved.filters[key]
  if(el.value!==value&&Array.from(el.options).some(x=>x.value===value)){el.value=value;el.onchange?.()}
 }
 root.addEventListener('change',remember)
 root.addEventListener('timeupdate',remember,true)
 release=()=>{remember();player.destroy()}
 bindCapture(root,c,player)
 bindIssue(root,c,num,player,current)
 if(app.admin&&!['DEMO','LIVE'].includes(c.source)){
  const open=document.createElement('a')
  open.className='btn secondary';open.textContent='重放与回归';open.id='traceReplay'
  const update=()=>{
   const turn=current()?.turn||num
   const ms=Math.max(0,Math.floor(player.position()))
   const args=new URLSearchParams({vs:query.get('vs')||'B',turn,ms})
   open.href='#validation/media/call~'+c.id+'?'+args
  }
  update()
  open.addEventListener('pointerdown',update)
  open.addEventListener('focus',update)
  open.addEventListener('click',update)
  main.querySelector('.title .buttons')?.append(open)
 }
 attachTelephone(root,c)
 if(answer)texts(c,root,alive,player)
 peerTools(c,root,alive,player)
}
