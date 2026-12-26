import {esc,link} from '../../ui.js'
import {eventCues} from './queue.js'
import {qualityName,withdrawal} from './quality.js'

// 原录音轴上的可用事件。网关通知仅能说明报告了什么，不能从缺失或首包推定实播。
export function diagnostics(v,archive){
 if(!v)return ''
 const events=eventCues(v),result=v.take.result
 const revoke=events.filter(e=>['realtime.gate.revoked','realtime.gate.withdrawn'].includes(e.source)).at(-1)
 const released=revoke&&events.some(e=>e.source==='realtime.gate.open'&&e.at>=revoke.at)
 const note=withdrawal(v)&&revoke&&!released?'已撤回，未见后续放行证据。请复查是否重新生成并放行。':
  v.scan.cut?'录音末尾可能被截断。请先听末尾，再判断回答是否完整。':
  !v.scan.evidence?'没有完整的双轨依据，暂时无法对齐。':''
 const chips=events.map((e,i)=>'<button type="button" data-event="'+i+'" aria-pressed="false"><b>'+
  (e.at/1000).toFixed(2)+' s</b><span>'+esc(e.label)+'</span></button>').join('')
 return '<h3>判据与事件 · '+esc(v.side)+'</h3><p>'+esc(qualityName(v))+' · '+(v.human?'人工 v'+v.human.version:'未经人工确认')+'</p>'+
  (note?'<p class="reviewWarning">'+esc(note)+'</p>':'')+
  '<p class="small">从事件前 300 ms 起听。网关时间按收到消息的位置显示，首包不代表起声。</p>'+
  '<div class="reviewEvents">'+(chips||'<p class="small">无可定位的事件。</p>')+'</div>'+
  '<div class="reviewSource" aria-live="polite"></div>'+
  '<p class="small">原报告调度最大偏差 '+(Number.isFinite(result?.lagMs)?result.lagMs+' ms':'未知')+
  '。逐事件误差、回答代次和未上报的事件无法推断。</p>'+
  (!archive?link('trace/'+v.id,'全链路时间轴','wave','text')+link('calls/'+v.id,'查看完整通话',null,'text'):'')
}

export function showCue(root,b,v,play){
 const cue=eventCues(v)[Number(b.dataset.event)]
 if(!cue)return
 for(const el of root.querySelectorAll('[data-event]'))el.setAttribute('aria-pressed',String(el===b))
 root.querySelector('.reviewSource').textContent=[cue.source,cue.at+' ms',cue.text].filter(Boolean).join(' · ')
 if(v.scan.evidence)play.seek(cue.at)
}
