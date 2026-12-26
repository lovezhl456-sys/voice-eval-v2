import {esc,chip,millis} from '../../ui.js'
import {stages,states,sources,sec} from './events.js'

const clocks={media:'媒体帧',monotonic:'本机单调时钟',input:'上报的输入进度',gateway:'网关本地上报',unknown:'旧记录无绝对时间'}
function caution(e){
 if(e.status==='late'||e.withdrawn)return '迟到或已撤回的信息不计入新一代回答。'
 if(e.status==='cancelled')return '已撤回的生成内容不代表实际播出。'
 if(e.code==='answer'||e.event==='first_delta')return '系统生成文字不保证完整播出。'
 if(e.event==='first_chunk'||e.code==='realtime.chunk')return '首包可能含静音，须另看首个有效声。'
 if(e.source==='gateway')return '网关上报时间和本地收到通知的时刻可能不同。'
 return '录音坐标按本侧媒体对照，不能推断远端的到耳时间。'
}

export function evidence(e){
 if(!e)return '<p>该通话没有可定位的阶段记录。</p>'
 const row=(k,v)=>'<dt>'+k+'</dt><dd>'+esc(v??'—')+'</dd>'
 const proven=(name,value,label)=>value==null?'':row(name,label??value)
 const num=n=>Number.isFinite(n)?Number((n/1000).toFixed(3))+' ms':'—'
 return `<div class="traceHeading">${chip(stages[e.stage]||'其他','blue')} <b>${esc(e.name)}</b>${chip(states[e.status]||'未标明',e.status==='observed'?'green':'')}</div>
 <dl>${row('录音坐标',sec(e.ms))}${row('来源',sources[e.source])}
 ${row('计时基准',clocks[e.clock])}${proven('请求耗时',e.durationUs,num(e.durationUs))}
 ${proven('输入段',e.turn)}${proven('回答代次',e.generation)}${proven('本通请求',e.span)}
 ${proven('自跟踪开始',e.monoUs,num(e.monoUs))}${proven('上报原值',e.valueMs,millis(e.valueMs))}
 </dl><p>${esc(caution(e))}</p>${e.text?'<p class="traceText">'+esc(e.text)+'</p>':''}
 <small>${esc(e.code)} · ${e.raw?'原事件，未关联代次与请求':'记录 '+(e.seq??'—')}</small>`
}

export function eventList(events,selected){
 return events.map(e=>`<button type="button" data-evt="${e.id}" aria-pressed="${selected===e.id}">
  <span>${e.ms==null?'媒体前':sec(e.ms)}</span>
  <span>${esc(stages[e.stage]||'其他')}</span><b>${esc(e.name)}</b><small>${e.generation?'代次 '+e.generation:''}</small>
  <span class="traceState ${esc(e.status)}">${esc(states[e.status]||'未标明')}</span>
  <small>${esc(e.text||sources[e.source]||'')}</small></button>`).join('')||'<p>该筛选条件下没有事件。可切回全部。</p>'
}
