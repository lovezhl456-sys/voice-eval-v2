import {esc,chip,link,icon,outcomes,statuses} from '../../ui.js'
export const ms=value=>Number.isFinite(value)?Math.round(value).toLocaleString('en-US')+' ms':'—'
export const secs=value=>Number.isFinite(value)?(value/1000).toFixed(2)+' s':'—'
export const percent=(n,total)=>total?(100*n/total).toFixed(1).replace(/\.0$/,'')+'%':'—'
export const ids=s=>String(s||'').slice(-6)
export const dollars=n=>Number.isFinite(n)?'$'+(n/1e9).toFixed(5):'—'
export const compact=s=>String(s||'').replace(/ · [a-z0-9_-]{9,}$/i,'')
export const names=c=>outcomes[c.v]||statuses[c.run?.status]||'缺测'
export const pointLabel=t=>t!=null?(t/1000).toFixed(2)+' 秒':'未定位'
export const status=c=>chip(names(c),!c.done?c.failed?'red':'':c.early?'red':['PASS','TIMELY'].includes(c.v)?'green':'amber')
export const btn=(act,label,css='',img='')=>'<button type="button" data-ix="'+esc(act)+'" class="'+esc(css)+'">'+(img?icon(img):'')+esc(label)+'</button>'
export const option=(id,title,selected)=>'<option value="'+esc(id)+'"'+(selected===id?' selected':'')+'>'+esc(title)+'</option>'
export const timeLink=(c,t=null,turn=1,label='时间轴')=>c.run?.result?link('trace/'+c.run.id+'/'+turn+(t!=null?'?ms='+t:''),label,'wave','text'):''
export const summary=(label,body,extra='')=>'<div class="ix-heading"><div><h2>'+esc(label)+'</h2><p>'+esc(body)+'</p></div>'+extra+'</div>'
export function trackName(v,side){
 const id=v.rows.find(r=>r[side]?.run?.target)?.[side]?.run?.target
 return v.job.names?.[id]||''
}
export function metric(m,label='',hint='',tone=''){
 const shown=label||m.title
 return '<button type="button" class="ix-metric '+tone+'" data-ix="metric:'+m.key+'" title="'+esc(m.description)+'">'+
  '<span>'+esc(shown)+icon('arrow',14)+'</span><strong>'+esc(m.display)+'</strong><small>'+esc(hint||m.total+' '+m.unit+'纳入 · '+(m.entries.length-m.total)+' 排除')+'</small></button>'
}
export function ratio(metric,label='',tone=''){
 return '<button type="button" class="ix-numeral '+tone+'" data-ix="metric:'+metric.key+'" title="'+esc(metric.description)+'">'+esc(label||metric.display)+'</button>'
}
export const meter=(num,den,tone='')=>'<span class="ix-bar '+tone+'"><i style="width:'+Math.max(0,Math.min(100,den?num/den*100:0))+'%"></i></span>'
export const callKey=c=>c.n+'-'+c.k
export const callBtn=(c,word='复听',turn=1)=>btn('call:'+callKey(c)+':'+turn,word,'text','ear')
export const info=(s,cls='')=>'<p class="ix-note '+cls+'">'+esc(s)+'</p>'
