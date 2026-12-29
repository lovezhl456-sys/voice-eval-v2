import {esc,options} from '../../ui.js'
import {actions,effects,phase} from '../labels.js'
import {btn,num,select} from '../ui.js'

const flag=(label,k,value)=>'<label class="mr-flag"><input type="checkbox" name="'+k+'" '+(value?'checked':'')+'>'+label+'</label>'
const op=(id,symbol,help,disabled=false)=>btn(id,symbol,'ghost','title="'+help+'" aria-label="'+help+'" '+(disabled?'disabled':''))
function tools(type,i,n){
 const ref=':'+type+':'+i
 const label=(type==='events'?'事件':'异常')+(i+1)
 return '<div class="mr-order">'+op('up'+ref,'↑','上移'+label,i===0)+op('down'+ref,'↓','下移'+label,i+1===n)+
  op('duplicate'+ref,'复制','复制'+label)+op('remove'+ref,'删除','删除'+label)+'</div>'
}
function segments(e,i,protocol){
 if(!['AUDIO','BAD_AUDIO'].includes(e.kind))return ''
 const list=e.signal.map((s,j)=>`<div class="mr-segment" data-part="${j}">${num('包长（点）','samples',s.samples,24000)}
  ${num('幅值','level',s.level,32767,-32768)}${num('频率 Hz','hz',s.hz,7900)}
  ${s.offset||e.signal.length>1?num('起始点','offset',s.offset,1440000):''}
  ${e.signal.length>1?btn('cut:'+i+':'+j,'移除此段','text'):''}</div>`).join('')
 const flags=protocol==='FISH'?flag('分片','fragment',e.fragment)+flag('短事件名','alias',e.alias):''
 return '<div class="mr-signals">'+list+btn('segment:'+i,'添加信号段','text')+flags+'</div>'
}
const control=(name,label,opts,value)=>'<label>'+esc(label)+'<select name="'+name+'">'+options(opts,value)+'</select></label>'
export function inputRow(e,i,s){
 const list={...actions}
 if(s.protocol==='FISH')delete list.REPLACE
 if(s.protocol==='STREAM')delete list.CLEAR
 return `<li class="mr-input" data-index="${i}" data-type="events">
  <div class="mr-input-base"><b>${i+1}</b>${num('到达帧','frame',e.frame,6000)}${control('phase','帧内位置',phase,e.phase)}
  ${control('kind','动作',list,e.kind)}${num('回答代次','generation',e.generation,4096)}
  ${num('话轮','turn',e.turn,128,1)}${tools('events',i,s.events.length)}</div>${segments(e,i,s.protocol)}</li>`
}
const inserted=new Set(['INTERRUPT','CANCEL','REPLACE','CLEAR','DISCONNECT','NO_CLOSE','HANDSHAKE_FAIL'])
const strength={SPLIT:'切分点',TRIM:'截去点数',DELAY:'延迟帧数',LATE:'推迟帧数',JITTER:'± 帧数',PAUSE:'暂停帧数',
 DUPLICATE:'间隔帧数',MIX:'提前帧数'}
export function faultRow(f,i,s){
 const type=f.effect,when=inserted.has(type)
 const list={...effects}
 if(s.protocol==='STREAM'){delete list.CLEAR;delete list.ANONYMOUS}
 if(s.protocol==='FISH')delete list.REPLACE
 const target=when?'目标代次':'选代 · 0 全部'
 const hint=strength[type]
 return `<li class="mr-input" data-index="${i}" data-type="faults"><div class="mr-input-base">
  <b>${i+1}</b>${select('异常类型','effect',list,type)}
  ${num(target,'generation',f.generation,4096)}${num(when?'发生帧':'起始帧','fromFrame',f.fromFrame,2999)}
  ${when?'':num('截止帧','toFrame',f.toFrame,2999)}
  ${select('触发位置','phase',phase,f.phase)}${tools('faults',i,s.faults.length)}</div>
  <div class="mr-signals">${when?'':num('起始包号','firstPacket',f.firstPacket,4096)+num('截止包号','lastPacket',f.lastPacket,4096)}
  ${hint?num(hint,'amount',f.amount,24000):''}${num('概率 %','chance',f.chance,100,1)}
  <small>${describe(type)}</small></div></li>`
}
function describe(effect){
 const map={INTERRUPT:'模拟打断后收到取消。',MIX:'将所选代音频提前，与队列中其他代共同取帧。',PAUSE:'到选定时刻为止暂停所选包的投递，随后恢复。',
  MERGE:'相邻包两两合并，使用较早的时刻。',SWAP:'两两交换所选包，保留原到达时刻。',BURST:'把选中的包集中到起始帧。',SPLIT:'从每个命中包的开头计数。',
  NO_CLOSE:'模拟收尾时没有确认。',HANDSHAKE_FAIL:'在播放开始前模拟握手失败。',ANONYMOUS:'保留音频，去掉回答编号。'}
 return map[effect]||(inserted.has(effect)?'在指定阶段末尾插入事件。':'包号从 1 开始，填 0 表示不限。')
}
export function normalize(f){
 if(inserted.has(f.effect)){
  f.toFrame=f.fromFrame
  f.firstPacket=f.lastPacket=0
  if(f.effect==='HANDSHAKE_FAIL')f.fromFrame=f.toFrame=0
 }
 if(!strength[f.effect])f.amount=0
}
