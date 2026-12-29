import {date,empty,esc,go,rows} from '../../ui.js'
import {btn,buildText,digest,get,head,listen,notice,num,pager,path,queue,select,to} from '../ui.js'
import {metrics,modes,steps} from '../labels.js'
import {builder} from './builder.js'

const assertion=e=>(e.action==='FINAL'?'最终':'帧 '+e.frame+' '+steps[e.action])+' · '+metrics[e.field]+' '+(e.min===e.max?e.min:e.min+'–'+e.max)
async function suite(ctx){
 const {body,id}=ctx
 const {entry:v,body:record}=await get('suites/'+id)
 const ids=[...new Set(record.cases.map(x=>x.choice.scene))]
 const titles=new Map()
 for(let i=0;i<ids.length;i+=5){
  if(!ctx.live())return
  await Promise.all(ids.slice(i,i+5).map(async k=>{const {entry}=await get('scenes/'+k);titles.set(k,entry)}))
 }
 if(!ctx.live())return
 const items=record.cases.map(({choice:c,rules,build,reference,input},i)=>{
  const scene=titles.get(c.scene)
  const base=reference?to('run','原投递 '+digest(reference),c.baseline,'text')+'<small>程序 '+digest(build)+'</small>':'未冻结原轨'
  const targets=c.expect.map(criterion=>esc(assertion(criterion))).join('<br>')
  return `<tr data-row-key="${i}"><td><label class="mr-flag"><input type="checkbox" name="item" checked value="${i+1}">${i+1}</label></td>
   <td>${to('scene',scene.title+' v'+scene.revision,c.scene,'text')}<small>${scene.protocol} · ${esc(rules)} · ${digest(input)}</small></td>
   <td>${base}</td><td>${targets||(!reference&&!c.failure?'无断言，计为缺证':'—')}<small>${c.failure?'预期故障 '+esc(c.failure):''}</small></td></tr>`
 }).join('')
 const change=(v.latest?to('freeze','另建修订',id):'')+to('freeze','复制集合',id,'secondary',{copy:1})
 body.innerHTML=`<section class="panel">${head(v.title+' · v'+v.revision,'冻结于 '+date(v.created)+' · 断言 v'+record.version,change)}
  ${notice('执行程序 '+buildText(ctx.info.build)+'。只比较相同输入和规则。真实时钟按声明的阈值检查，不套用虚拟时钟的精确顺序。')}
  <p class="mr-foot">集合修订号 <code>${v.id}</code> · 内容指纹 ${digest(v.fingerprint)}</p>
  ${rows(['选入','用例','基线','断言'],items)}
  <form class="mr-filters">${select('运行方式','mode',modes,'VIRTUAL')}${num('重复次数','repeats',1,Math.floor(48/record.cases.length),1)}
  ${btn('start','运行所选用例','primary')}${to('jobs','查看历史')}</form></section>`
 const form=body.querySelector('form')
 form.onsubmit=e=>{e.preventDefault();form.querySelector('[data-mr=start]').click()}
 listen(ctx,async action=>{
  if(action!=='start'||!form.reportValidity())return
  const select=Array.from(body.querySelectorAll('input[name=item]:checked'),el=>Number(el.value))
  if(!select.length)throw Error('请至少选择一个用例')
  await queue(ctx,{suite:id,select,mode:form.elements.mode.value,repeats:+form.elements.repeats.value,policy:select.length===record.cases.length?'ALL':'SELECT'})
 })
}
export async function render(ctx){
 if(ctx.page==='freeze')return builder(ctx)
 if(ctx.page==='suite')return suite(ctx)
 const page=Math.max(0,+ctx.params.get('page')||0)
 const items=await get('versions?kind=SUITE&page='+page)
 if(!ctx.live())return
 ctx.body.innerHTML='<section class="panel">'+head('回归集合','冻结合成输入、核准的原轨和断言。失败结果不会自动成为新基线。',to('freeze','新建集合','','primary'))+
  (items.length?rows(['集合','修订','冻结时间','内容摘要','操作'],items.map(v=>
    `<tr data-row-key="${v.id}"><td>${to('suite',v.title,v.id,'text')}</td><td>v${v.revision} · ${v.latest?'当前':'历史'}</td>
     <td>${date(v.created)}</td><td>${digest(v.fingerprint)}</td><td>${to('suite','选择并运行',v.id,'text')}</td></tr>`).join('')):
    empty('还没有冻结集合','先运行一个虚拟场景，核对轨迹后选择“固定为回归”。',to('library','选择场景')))+
  pager(page,items.length===40,n=>path('suites','',{page:n}))+'</section>'
}
