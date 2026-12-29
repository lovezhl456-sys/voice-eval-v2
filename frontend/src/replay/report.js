import {app,empty,esc,link,main,rows,state,title} from '../ui.js'
import {returnPoint} from '../shared/position.js'
import {get,buildText,nice,stats,to,digest,status} from './ui.js'
import {causes} from '../analysis/playout/evidence.js'
import {modes} from './labels.js'

// 复用已有报告、时间轴路由与行定位。合成投递在独立的任务域内，不可签发正式验收结论。
export async function mediaReport(id,rev){
 if(!app.admin){main.innerHTML=empty('需要管理权限','请先核对本机管理授权。');return}
 const packet=await get('jobs/'+id)
 if(rev!==app.revision)return
 const {job,rows:items}=packet
 const name='report/mr-'+id+'/all'
 const query=new URLSearchParams(location.hash.split('?')[1])
 const selected=query.get('vs')||''
 const columns=Array.from(new Set(items.map(r=>r.column)))
 const visible=items.filter(r=>!selected||r.column===selected)
 const jump=(r,kind)=>kind==='trace'?link('trace/mr-'+r.id+'/1?vs='+r.column,'时间轴',null,'text'):
   to('run','重放与回归',r.id,'text',{vs:r.column})
 const caption=job.mode==='LOOP'?'本机合成投递报告':'虚拟重放报告'
 const nav=link('validation/media/job~'+id,'返回运行任务','back')
 main.innerHTML=title(caption,'专项验证 · '+modes[job.mode]+' · '+buildText(job.build),nav)+
  `<div class="mr"><section class="panel"><div class="spread">${state(job.state)}
    <div class="buttons">${['',...columns].map(s=>link(name+(s?'?vs='+s:''),s?s+' 列':'全部列',null,s===selected?'selected':'ghost')).join('')}</div></div>
    ${stats([['原始投递',job.total],['独立输入',packet.inputs],['实际执行',packet.executions],['当前范围',visible.length]])}
    <p class="mr-foot">按原任务、列、遍次和用例定位。仅为合成实验，不计入正式评测、费用或验收。</p>
   ${visible.length?rows(['场景 / 原投递','输入与规则','结束','实写 / 清除 / 待播（点）','状态','定位'],visible.map(r=>{
    const s=r.summary,t=s?.total
    return `<tr data-row-key="${r.id}"><td><strong>${esc(r.title)}</strong><small>${nice(r)} · ${r.id.slice(0,8)}</small></td>
     <td>${r.protocol} v${r.revision}<small>${digest(r.input)} · ${esc(r.rules)}</small></td><td>${esc(causes[s?.cause]||'未知')}<small>${s?.endMs==null?'未知':s.endMs+' ms'}</small></td>
     <td>${t?[t.written,t.cleared,t.pending].join(' / '):'未知'}</td><td>${status(r.outcome)}</td>
     <td><div class="buttons">${s?jump(r,'trace')+jump(r,'review'):esc(r.note||'等待结果')}</div></td></tr>`
   }).join('')):empty('没有这列投递','请查看全部列。',link(name,'全部列'))}</section></div>`
}
