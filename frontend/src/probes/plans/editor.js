import {settings,defaults,routeInfo,readForm} from '../single.js'
import {btn,field,choose,check,pair,post,note,esc,code,stamp,prettyAmount,title,money,number,pickChoice} from '../common.js'
import {openTab,rename,mark,retarget} from '../../workspace/index.js'
import {toast} from '../../ui.js'

const labels=['周一','周二','周三','周四','周五','周六','周日']
const newPlan=()=>{
 const today=stamp(Date.now()).slice(0,10),next=stamp(Date.now()+7*86400000).slice(0,10)
 return {...defaults(),name:'',startDate:today,endDate:next,days:[1,2,3,4,5],start:'09:00',end:'18:00',
  interval:15,unit:'MINUTES',times:'10:00,16:00',daily:10,total:30,budget:'0',expires:next+'T23:59',baseRevision:0}
}
function unpack(plan){
 const {rule,name,choice:c,limits:l}=plan.spec
 return {name,...rule,times:rule.times.join(','),purpose:c.purpose,target:c.targetId+'/'+c.targetRevision,flow:c.flowId+'/'+c.flowRevision,
  amount:String(c.reserveMicros/1e6),daily:l.daily,total:l.total,budget:String(l.budgetMicros/1e6),sourceCallId:c.sourceCallId,
  expires:stamp(l.expiresMs,rule.zone).replace(' ','T'),baseRevision:plan.revision}
}
export function previewCard(slots,blocked,zone){
 return '<h3>未来三个可执行时点</h3>'+
  (slots.next.length?slots.next.map(at=>'<div class="p-line">'+code(stamp(at,zone))+'</div>').join(''):note(slots.notice,'amber'))+
  '<dl class="p-facts">'+pair('未来 24 小时理论时点',slots.candidates24h)+pair('额度内最多拨出',slots.max24h+' 通')+
   pair('预留上界',prettyAmount(slots.reserve24h))+pair('时区',zone)+'</dl>'+
  (blocked?note(blocked,'amber'):'')
}
export async function planEditor(ctx){
 const {body,data,id,tab}=ctx
 const [targets,flows,lines,items]=await Promise.all([ctx.read('targets'),ctx.read('flows'),ctx.read('lines'),id?ctx.read('plans'):[]])
 if(!ctx.alive())return
 const old=items.find(x=>x.plan.id===id)?.plan
 if(id&&!old)throw Error('未找到计划')
 const f=data.form??={...newPlan(),...(old?unpack(old):data.preset)}
 rename(old?'计划 · '+old.spec.name:'新建定期任务')
 const changed=old&&old.revision!==f.baseRevision
 body.innerHTML=title(old?'修改定期任务':'新建定期任务','先核对时点，再保存为未启用的修订。启用需要单独确认。')+
 '<div class="p-sheet"><section class="panel pad">'+
 (changed?note('其他窗口已改为 v'+old.revision+'，本页保留 v'+f.baseRevision+' 修改。请核对后另存。','amber'):'')+
 (old?.state==='ACTIVE'?note('保存新修订会暂停原计划。已经发出的呼叫按原约定收尾。','amber'):'')+
 field('name','计划名称',f.name,'maxlength="100" placeholder="例如　工作日上午巡检"')+
 settings(f,targets,flows)+
 '<div class="p-two">'+choose('unit','排期方式',{MINUTES:'间隔 · 分钟',HOURS:'间隔 · 小时',TIMES:'每天或每周指定时刻'},f.unit)+
 field('interval','间隔数值',f.interval,'type="number" min="1" max="1440"')+
 field('times','时刻（逗号分隔）',f.times,'placeholder="10:00,16:00"')+'</div>'+
 '<div class="p-days">'+labels.map((k,i)=>check('day'+(i+1),k,f.days.includes(i+1))).join('')+'</div>'+
 '<div class="p-two">'+field('start','每日开始',f.start,'type="time"')+field('end','结束（不含）',f.end,'type="time"')+
 field('startDate','起始日期',f.startDate,'type="date"')+field('endDate','截止日期（含）',f.endDate,'type="date"')+
 field('zone','时区',f.zone)+field('expires','授权截止（不含）',f.expires,'type="datetime-local" step="1"')+'</div>'+
 '<div class="p-three">'+field('daily','每日最多（通）',f.daily,'type="number" min="1"')+field('total','累计最多（通）',f.total,'type="number" min="1"')+
 field('budget','总预留（美元）',f.budget)+'</div><div class="buttons end">'+
 (old?btn('copyPlan','另存新计划','text'):'')+btn('preview','预览时点')+btn('save','仅保存，不启用','primary','check')+'</div></section>'+
 '<section class="panel pad"><div data-route></div><div data-slots aria-live="polite"></div>'+
 note('跨午夜按开始日选星期，间隔不重置。起止相同表示全天。缺失的当地时刻跳过，重复时刻仅取第一次。按拨出自然日计量，服务离线不补拨。')+'</section></div>'
 let serial=0,timer
 ctx.cleanup(()=>clearTimeout(timer))
 function read(){
  readForm(body,f)
  f.days=labels.map((_,i)=>i+1).filter(n=>body.querySelector('[name=day'+n+']').checked)
 }
 function update(){
  body.querySelector('[name=times]').parentElement.hidden=f.unit!=='TIMES'
  body.querySelector('[name=interval]').parentElement.hidden=f.unit==='TIMES'
  body.querySelector('[data-route]').innerHTML=routeInfo(f,targets,flows,lines)
 }
 async function input(){
  const {zone,startDate,endDate,days,start,end,unit}=f
  const choice=pickChoice(f,lines,targets)
  const expiresMs=(await post('plans/instant',{zone,local:f.expires})).ms
  return {id:id||null,baseRevision:f.baseRevision,spec:{name:f.name,choice,
   rule:{zone,startDate,endDate,days,start,end,unit,interval:number(f.interval),times:unit==='TIMES'?f.times.split(/[,，]/).map(x=>x.trim()):[]},
   limits:{daily:number(f.daily),total:number(f.total),budgetMicros:money(f.budget),expiresMs}}}
 }
 async function preview(){
  const version=++serial
  const out=body.querySelector('[data-slots]')
  try{
   if(!f.name||!f.target||!f.flow){out.innerHTML=note('填好计划名称并选择目标与流程后，即可查看实际时点。');return}
   const result=await post('plans/preview',await input())
   if(ctx.alive()&&version===serial)out.innerHTML=previewCard(result.slots,result.blocked,f.zone)
  }catch(e){if(ctx.alive()&&version===serial)out.innerHTML=note(e.message,'amber')}
 }
 body.oninput=()=>{
  serial++;read();update();ctx.dirty(true);clearTimeout(timer);timer=setTimeout(preview,320)
 }
 ctx.action=async a=>{
  read()
  if(a==='preview')return preview()
  if(a==='copyPlan')return openTab('probePlan',{fresh:true,data:{form:{...f,baseRevision:0,name:f.name+' · 副本'}},dirty:true})
  if(a!=='save')return
  const raw=JSON.stringify(f)
  const request=await input()
  if(!ctx.alive()||raw!==JSON.stringify(f))return
  const {plan}=await post('plans',request)
  if(raw!==JSON.stringify(f)){ctx.notify('提交期间表单已变化，已保留当前输入。请核对已保存的修订。');return}
  data.form=unpack(plan);mark(false,tab);retarget('probePlan/'+plan.id,tab)
  rename('计划 · '+plan.spec.name,tab)
  if(ctx.alive()){toast('已保存，计划尚未启用');openTab('probePlans')}
 }
 update();await preview()
}
