import {esc} from '../../ui.js'
import {download} from '../../shared/export.js'
import {playout,replyText,causeText,time,duration,clearNames} from './evidence.js'

const number=n=>n==null?'未知':n.toLocaleString('zh-CN')
const metric=(label,value,style='')=>'<div class="po-stat '+style+'"><small>'+label+'</small><b>'+esc(value)+'</b></div>'
const seek=(at,label)=>at==null?'未知':'<button class="text" type="button" data-po-time="'+at+'">'+esc(label||time(at))+'</button>'
const cells=b=>['enqueued','written','cleared','pending','inFlight'].map(k=>'<td>'+number(b?.[k])+'</td>').join('')
function allocation(t){
 if(!t?.enqueued)return ''
 const parts=[['written','写入'],['cleared','清除'],['pending','待播'],['inFlight','取出未写']].filter(([k])=>t[k])
 return '<div class="po-scale" aria-hidden="true">'+parts.map(([k])=>
  '<i class="po-'+k+'" style="flex:'+t[k]+'"></i>').join('')+'</div>'+
  '<div class="po-key">'+parts.map(([k,title])=>
   '<span><i class="po-'+k+'"></i>'+title+' '+duration(t[k])+'</span>').join('')+'</div>'
}
function breakdown(e){
 const t=e.total
 const replies=(e.replies||[]).map(r=>{
  const event=r.cancelled?'取消 '+seek(r.cancelMs):r.ended?'结束 '+seek(r.endMs):'未见结束'
  return '<tr><td>'+(r.turn?'第 '+r.turn+' 轮':'话轮未知')+' · 回答 '+r.generation+'</td><td>'+event+'</td>'+cells(r.samples)+'</tr>'
 }).join('')
 const unassigned=e.unassigned?.enqueued?'<tr><td>无法归属</td><td>—</td>'+cells(e.unassigned)+'</tr>':''
 const removals=(e.removals||[]).map(c=>'<li>'+seek(c.ms)+' '+(clearNames[c.cause]||'原因未知')+
  (c.generation?' · 回答 '+c.generation+' 触发':' · 触发代次未知')+' · 全队列移除 '+number(c.samples)+' 样点</li>').join('')
 const extras=[e.invalidPackets?'解码失败 '+e.invalidPackets+' 包':'',e.filteredPackets?'取消后过滤 '+e.filteredPackets+' 包':'',
  e.rejectedSamples?'入队前拒绝 '+number(e.rejectedSamples)+' 样点':''].filter(Boolean)
 return '<p class="po-source">'+esc(e.transport)+' 直连 · 24 kHz 单声道 PCM16 · 已解码 '+number(e.packets)+' 包 / '+
  number(e.sourceSamples)+' 样点（'+number(e.sourceSamples==null?null:2*e.sourceSamples)+' 字节）'+
  (extras.length?' · '+extras.join(' · '):'')+'</p>'+
  allocation(t)+'<div class="table-wrap"><table><caption>16 kHz 单声道 · 整数样点</caption>'+
  '<thead><tr><th>观测范围</th><th>回答事件</th><th>累计入队</th><th>写入助手轨</th><th>清除</th><th>待播</th><th>取出未写</th></tr></thead>'+
  '<tbody><tr><th>本机全通</th><td>截止 '+time(e.endMs)+'</td>'+cells(t)+'</tr>'+replies+unassigned+'</tbody></table></div>'+
  '<p>录音轨共 '+number(t&&e.padding!=null?t.written+e.padding:null)+' 样点，播放器补零 '+number(e.padding)+
  '。实际收到的静音计入队列，播放器补零单列。'+(e.anonymousEndMs!=null?'另有未归属的结束事件 '+time(e.anonymousEndMs)+'。':'')+'</p>'+
  (removals?'<ul class="po-clears">'+removals+'</ul>':'')+(e.omittedRemovals?'<p>另有 '+e.omittedRemovals+' 条清除未逐条保留。</p>':'')
}

export function capturePanel(c){
 const e=playout(c.result),t=e.total
 const gap=e.gaps.join('、')
 const detail=e.version===1?breakdown(e):''
 const label=e.endMs==null?causeText(e):time(e.endMs)+' · '+causeText(e)
 const tail=e.endMs&&c.assistant?seek(Math.max(0,e.endMs-2000),'复听末段'):''
 const limit=e.endMs&&c.assistant?'<button type="button" class="text" id="poCutoff">定位截止帧</button>':''
 const boundary=t?.pending?'还有 '+duration(t.pending)+' 未写入助手轨。':''
 const note=boundary+'远端是否听到、内容是否完整仍需核对。'
 const frame=e.version&&e.endMs?' · 第 '+number(e.endMs/20)+' 帧写完':''
 return '<section class="panel po-panel" aria-label="采集与播放">'+
  '<div class="po-summary">'+metric('采集截止'+frame,label)+metric('回答状态',replyText(e))+
  metric('写入助手轨',duration(t?.written))+metric('已清除',duration(t?.cleared))+
  metric('截止待播',duration(t?.pending),t?.pending?'po-warn':'')+'</div>'+
  '<div class="po-ops"><span class="'+(gap?'po-gap':'po-complete')+'">'+esc(gap||'本机计量齐全')+'</span>'+
  '<span class="small">'+esc(note)+'</span>'+limit+tail+
  '<button type="button" class="text" id="poDownload">脱敏下载</button></div>'+
  (detail?'<details><summary>样点与回答明细 · 证据 v1</summary>'+detail+
   '<small>时间为本机媒体帧位置。点击事件时间可从前 300 ms 复听。播放仅取自本通已保存录音。</small></details>':'')+'</section>'
}

export function bindCapture(root,c,player){
 const e=playout(c.result)
 const cutoff=root.querySelector('#poCutoff')
 if(cutoff)cutoff.onclick=()=>{
  root.querySelector('audio')?.pause()
  player.set(Math.max(0,e.endMs-20))
 }
 root.querySelector('#poDownload').onclick=()=>download('单通采集与播放-脱敏',{
  version:1,originalColumn:/^[A-E]$/.test(c.slot)?c.slot:null,round:c.roundNo,measurement:e})
 for(const el of root.querySelectorAll('[data-po-time]')){
  el.onclick=()=>{
   const at=Number(el.dataset.poTime)
   const tail=el.closest('.po-ops')
   player.set(Math.max(0,at-(tail?0:300)),true)
  }
 }
}
