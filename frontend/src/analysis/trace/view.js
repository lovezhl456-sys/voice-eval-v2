import {capturePanel} from '../playout/panel.js'
import {chip,link,esc,title,options,outcomes,millis} from '../../ui.js'
import {sec,sides,stages,setupValue,omissionNotice} from './events.js'
import {mediaView} from './plot.js'
import {returnPoint} from '../../shared/position.js'
import {cueBar} from './listening.js'

const hear=(n,val)=>'<div><small>'+esc(n)+'</small><strong>'+esc(val)+'</strong></div>'

export function traceView(c,{num,segment,points,info,first,answer}){
 const r=c.result||{},turns=r.turns||[]
 const has=r.trace?.points?.length>0
 const warning=omissionNotice(r)
 const old=points.filter(e=>e.supplement).length
 const slot=/^[B-E]$/.test(c.slot)?c.slot:'B'
 const report='report/'+c.job+'/all?vs='+slot
 const from=returnPoint()
 const links=(from?link(from.from.slice(1),from.name,'back','secondary traceReturn voiceReturn'):'')+
  (from?.from.startsWith('#report/')?'':link(report,'原报告','back'))+link('calls/'+c.id+'/'+num,'逐轮听评','ear')+
   (answer?link('labels/answers/'+c.job+'~'+slot+'~'+c.id+'~~all~'+c.slot,'回答复核'):'')
 const filters={all:'关键事件',original:'全部记录',abnormal:'撤回与异常',...Object.fromEntries(Object.entries(stages).filter(([k])=>points.some(e=>e.stage===k)))}
 const rounds=[...new Set([...turns.map(t=>t.turn),...points.map(e=>e.turn)].filter(Boolean))].sort((a,b)=>a-b)
 const groups=[...new Set(points.map(e=>e.generation).filter(Boolean))]
 const summary=setupValue(r)
 return title('全链路时间轴',c.title+' · '+c.slot+' 版 · 第 '+c.roundNo+' 遍 · '+c.batch,links)+
 `<div class="tracePage">
 <div class="traceIntro panel">
 <div class="traceHint ${info.tone?'isWarn':''}"><strong>${esc(info.label)}</strong><small>${esc(info.text)}</small></div>
 ${hear('原判',outcomes[r.verdict]||'无结论')}${hear('准备耗时',millis(summary))}${hear('录音起声',sec(first?.ms))}${hear('句末至首声',millis(segment?.waitMs??(num===1?r.firstMs:null)))}
 </div>
 ${capturePanel(c)}
 <div class="traceMain">
 <section class="panel tracePlot"><div class="spread"><h2>双轨与事件</h2><div id="tracePeer"></div></div>
 ${mediaView(c)}
 ${cueBar(points)}
 ${answer?'<div id="traceWords" class="small">正在核对已有转写…</div>':''}
 <div class="traceFooter"><small>同色圆点可跳听，数字表示多条事件，重复点击切换。左右键 1 秒，按住 Shift 为 0.1 秒。</small>
 <span>${chip(sides[r.trace?.observer]||(has?'本机记录':'历史录音'),'blue')} ${chip(has?'结构化追踪':'按原事件展示')}</span></div>
 </section>
 <section class="panel traceDetail"><div class="spread"><h2>事件详情</h2><button class="text" id="traceFollow" aria-pressed="true">跟随播放</button></div>
 <div id="traceEvidence"></div><div id="traceFix"></div></section>
 </div>
 <section class="panel traceFlow"><div class="spread"><h2>事件列表 <small id="traceTotal"></small></h2><div class="buttons">
 <select aria-label="事件阶段" id="traceStage">${options(filters,'all')}</select>
 <select aria-label="投递段" id="traceTurn">${options({'':'全部输入',...Object.fromEntries(rounds.map(n=>['t'+n,'输入段 '+n]))},'')}</select>
 <select aria-label="回答代次" id="traceGen">${options({'':'全部代次',...Object.fromEntries(groups.map(n=>['g'+n,'回答 '+n]))},'')}</select>
 <button id="traceReset" type="button" class="ghost">清空筛选</button>
 </div></div>
 <div id="traceList"></div>
 <p class="small">${has?'输入段按投递顺序编号，回答代次独立。未能确认归属的事件保留空值。':'旧记录只有媒体帧及原事件，无法补推请求、回答代次或首个词元。'} 媒体帧粒度 20 ms。录音位置与单调时钟、网关上报时间分开显示。${old?'可切换「全部记录」查看 '+old+' 条补充日志。':''}</p>
 ${warning?'<p class="warn">'+esc(warning)+'</p>':''}
 <details><summary>全通文字与证据边界</summary><p>识别文字　${esc(r.heard||'未记录')}</p><p>生成文字　${esc(r.answer||'未记录')}</p>
 <p>生成文字可能含未播出的尾句。没有时标的文字仅保留原顺序。电话的接收与发送侧均不能代表用户耳边的声音。</p></details>
 </section></div>`
}
