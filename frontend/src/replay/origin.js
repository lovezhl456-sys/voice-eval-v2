import {app,esc,link} from '../ui.js'
import {returnPoint} from '../shared/position.js'
import {get,head,notice,stats,to} from './ui.js'
import {scopes} from './labels.js'

export async function render(ctx){
 const {id,body,params}=ctx
 if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('请从原报告或时间轴进入')
 const item=await get('original/'+id)
 if(!ctx.live())return
 const vs=/^[B-E]$/.test(params.get('vs'))?params.get('vs'):'B'
 const turn=Math.max(1,Math.min(128,parseInt(params.get('turn'),10)||1))
 const at=Math.max(0,Math.min(99999999,parseInt(params.get('ms'),10)||0))
 const from=returnPoint()
 const back=from?link(from.from.slice(1),from.name,'back','secondary voiceReturn'):
  item.job?link('report/'+item.job+'/all?vs='+vs,'返回原报告','back'):''
 const trace='trace/'+id+'/'+turn+'?vs='+vs+'&ms='+at
 const label=item.scope==='LISTEN'?link(trace,'返回时间轴复听','ear','primary'):''
 const issue=item.job&&item.scope==='LISTEN'&&app.trends?link('issues/'+item.job+'/'+id+'?turn='+turn+'&ms='+at,'查看问题追踪'):''
 body.innerHTML=`<section class="panel">${head(scopes[item.scope],'原评测 · 仅读取证据范围',back)}
  ${notice(item.reason,'warn')}
  ${item.job?stats([['原投递',id.slice(0,10)],['实际列',item.slot],['原遍次',item.round],['话轮',turn],['听点',at+' ms'],['计量版本',item.version?'v'+item.version:'未知']]):''}
  <div class="buttons">${label}${issue}${to('new','另建合成假设')}</div>
  <p class="mr-foot">新建假设不带入原声、题目或真实投递内容。实验结果不改变正式判定。</p></section>`
}
