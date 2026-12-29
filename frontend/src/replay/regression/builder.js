import {date,esc,go,options} from '../../ui.js'
import {btn,buildText,field,get,head,listen,notice,num,path,select,submit,to,valid} from '../ui.js'
import {failures,metrics,positive,steps} from '../labels.js'

const checks=Object.fromEntries(['FINAL','BEFORE_TAKE','TAKE','WRITE','CLEAR','CANCEL','REPLACE','SEAL'].map(k=>[k,steps[k]]))
const create=(scene,baseline=null)=>({scene,baseline,failure:'',expect:[]})
const refLabel=r=>r.title+' v'+r.revision+' · '+r.protocol+' · '+r.fingerprint.slice(0,7)
function criterion(x,i,j){
 return `<div class="mr-filters mr-criterion" data-test="${j}">${select('截点','action',checks,x.action)}
   ${num('帧号','frame',x.frame,2999)}${select('指标','field',metrics,x.field)}
   ${num('下限','min',x.min,2000000,-60000)}${num('上限','max',x.max,2000000,-60000)}
   ${btn('uncheck:'+i+':'+j,'移除断言','text')}</div>`
}
export async function builder(ctx){
 const {body,id,params}=ctx
 const [parent,first]=await Promise.all([id?get('suites/'+id):null,get('versions?kind=SCENE')])
 if(!ctx.live())return
 const copy=params.has('copy'),revise=!!id&&!copy
 const data=parent?parent.body.cases.map(x=>x.choice):[]
 const scenes=new Map(first.map(entry=>[entry.id,entry]))
 let page=0,more=first.length===40,request=0
 const scope=params.get('scene'),origin=params.get('run')
 if(scope&&valid(scope))data.push(create(scope,valid(origin)?origin:null))
 if(!data.length&&first.length)data.push(create(first[0].id))
 if(!data.length){
  body.innerHTML=notice('请先在场景库保存一个合成场景。')+to('library','打开场景库');return
 }
 const choices=new Map()
 for(const c of data)if(!scenes.has(c.scene))scenes.set(c.scene,(await get('scenes/'+c.scene)).entry)
 if(!ctx.live())return
 const title=parent?parent.entry.title+(copy?' · 副本':''):''
 body.innerHTML=`<form class="panel">${head(revise?'修改集合':'冻结回归集合','已保存的基线不可改写。可按用例选择通过的原轨，或输入独立的数值范围。',to('suites','返回集合','','ghost'))}
  ${field('集合名称','title',title,'maxlength="120" required')}
  ${notice('按每条用例的原协议、规则与样点判断。所有范围含两端，单位为样点，时间指标另标毫秒。最终汇总忽略帧号，其他截点取该帧第一次命中的动作。冻结真实回环时须添加检查范围。')}
  <div data-cases></div>
  <div class="buttons">${btn('add','添加用例')}${btn('more','加载更早场景')}${btn('save','冻结并保存','primary')}</div>
 </form>`
 const form=body.querySelector('form'),list=form.querySelector('[data-cases]'),save=form.querySelector('[data-mr=save]')
 const runs=new Map()
 async function load(c){
  if(!runs.has(c.scene)){
   const items=await get('runs?scene='+c.scene)
   runs.set(c.scene,items.filter(r=>r.state==='DONE'&&positive.includes(r.outcome)&&r.outcome!=='EXPECTED'&&r.summary?.gaps?.length===0))
  }
  const candidates=runs.get(c.scene)
  if(c.baseline&&!candidates.some(r=>r.id===c.baseline))candidates.push(await get('runs/'+c.baseline))
  choices.set(c.scene,Object.fromEntries(candidates.map(r=>[r.id,r.protocol+' · '+(r.mode==='LOOP'?'回环':'虚拟')+' · '+buildText(r.build)+' · 投递 '+r.id.slice(0,8)+' · 峰值 '+r.summary?.peak])))
 }
 async function draw(){
  const seq=++request
  save.disabled=true
  form.querySelector('[data-mr=more]').hidden=!more
  for(const c of data){
   await load(c)
   if(!ctx.live()||seq!==request)return
  }
  const names=Object.fromEntries(Array.from(scenes,([key,value])=>[key,refLabel(value)]))
  list.innerHTML=data.map((c,i)=>`<section class="mr-case" data-case="${i}">
   <div class="spread"><h3>用例 ${i+1}</h3><div class="buttons">${btn('assert:'+i,'添加断言','text')}
    ${btn('remove:'+i,'移除用例','text')}</div></div>
   <div class="mr-filters">${select('场景修订','scene',names,c.scene)}
    ${select('核准的原轨','baseline',{'':'不冻结原轨',...choices.get(c.scene)},c.baseline||'')}
    ${select('预期结束','failure',{'':'无工程故障',...failures},c.failure)}
    ${to('scene','查看输入',c.scene,'text')}</div>${c.expect.map((x,j)=>criterion(x,i,j)).join('')}</section>`).join('')
  save.disabled=false
 }
 form.onsubmit=e=>{e.preventDefault();save.click()}
 form.oninput=e=>{
  const el=e.target,box=el.closest('[data-case]')
  if(!box)return
  const c=data[box.dataset.case],test=el.closest('[data-test]')
  const target=test?c.expect[test.dataset.test]:c
  if(!Object.hasOwn(target,el.name))return
  target[el.name]=el.type==='number'?el.valueAsNumber:el.name==='baseline'?el.value||null:el.value
  if(el.name==='scene'){c.baseline=null;draw().catch(failure=>{if(ctx.live())list.textContent=failure.message})}
 }
 listen(ctx,async action=>{
  const [op,i,j]=action.split(':')
  if(op==='save'){
   if(!form.reportValidity())return
   const record=await submit(ctx,'suites',{title:form.elements.title.value,parent:parent?.entry.id||null,revise,cases:data})
   if(ctx.live())go(path('suite',record.id));return
  }
  if(op==='more'){
   const next=await get('versions?kind=SCENE&page='+(page+1))
   for(const v of next)scenes.set(v.id,v)
   more=next.length===40;page++
  }
  if(op==='add'){
   if(data.length>=48)throw Error('一个集合最多 48 条用例')
   data.push(create(scenes.keys().next().value))
  }
  if(op==='remove'){
   if(data.length===1)throw Error('请保留至少一个用例')
   data.splice(i,1)
  }
  if(op==='assert'){
   if(data[i].expect.length>=32)throw Error('每项最多 32 个断言')
   data[i].expect.push({frame:0,action:'FINAL',field:'pending',min:0,max:0})
  }
  if(op==='uncheck')data[i].expect.splice(j,1)
  await draw()
 })
 await draw()
}
