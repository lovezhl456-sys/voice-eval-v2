import {app,main,api,esc,title,link,chip,millis,empty,toast,go} from '../../ui.js'
import {tags,pairRows,anchor,windowMs,delay} from './data.js'

const valid=id=>/^[0-9a-f-]{36}$/.test(id)
const sec=ms=>Number.isFinite(ms)?(ms/1000).toFixed(2)+' 秒':'—'
const label=(text,key)=>'<button data-listen="'+key+'" type="button" class="secondary">'+esc(text)+'</button>'
const url=(job,ref,side,n)=>'listen/'+job+'/'+ref+'~'+side+'~'+n
let stop
export function leaveListening(){stop?.();stop=null}

function summary(track){
 const {hint,run}=track
 const marker=anchor(track)
 const status=run.status==='FAILED'?'通话失败':run.result?.verdict==='EARLY'?'原判抢答':null
 const labels=hint?.tags?.map(k=>chip(tags[k]||'待核',['ok','hold'].includes(k)?'green':'amber')).join('')||''
 const at=marker==null?'':'/1?ms='+Math.round(marker)
 const cut=track.name.lastIndexOf(' · ')
 const version=cut>0?'<details><summary>版本号</summary><code>'+esc(track.name.slice(cut+3))+'</code></details>':''
 const name=cut>0?track.name.slice(0,cut):track.name
 const voice=delay(hint,'voiceMs')
 return '<div class="lpFacts"><h3>'+esc(name)+'</h3>'+version+'<div class="buttons">'+(status?chip(status,'amber'):'')+labels+'</div>'+
 (hint?'<dl><div><dt>用户末音</dt><dd>'+sec(hint.endMs)+'</dd></div><div><dt>首声等待</dt><dd>'+(voice<0?'提前 '+millis(-voice):millis(voice))+
 '</dd></div><div><dt>要点等待</dt><dd>'+millis(delay(hint,'usefulMs'))+'</dd></div></dl>':
 '<p class="small">本通没有核实过的要点坐标。原判首声等待 '+millis(run.result?.firstMs)+'。</p>')+
 '<div class="buttons">'+(marker==null?'':label('听 '+sec(marker)+' 前后各 2 秒','focus'))+
 link('calls/'+run.id+at,'原通话','ear','text')+link('trace/'+run.id+at,'时间轴','wave','text')+'</div></div>'
}

export async function listening(job,section,rev){
 leaveListening()
 const [ref='same',side='AB',raw='1']=(section||'same~AB~1').split('~')
 const cross=ref!=='same'
 const invalid=reason=>{main.innerHTML=empty('无法进行同题复听',reason,link('jobs','评测任务'))}
 if(!valid(job)||cross&&!valid(ref)||cross!==(side!=='AB'))return invalid('请从已结束的双路线任务进入。')
 const load=id=>api('jobs/'+id+'?listening=true')
 const [current,prior]=await Promise.all([load(job),cross?load(ref):null])
 if(app.revision!==rev)return
 const completed=x=>x?.scope==='FIXED'&&x.paired&&x.plan.targets.length===2&&['COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED'].includes(x.status)
 if(!completed(current)||cross&&!completed(prior))return invalid('需要已结束、保留双路录音的固定任务。')
 const rows=pairRows(current,prior,side)
 if(!rows.length)return invalid('找不到可用的相同线路和判据，请核对两个任务。')
 const count=rows.filter(r=>r.pairable).length
 const order=new Map()
 let index=Math.max(0,Math.min(rows.length-1,(Number.isSafeInteger(+raw)?+raw:1)-1))
 let reveal=false
 const release=()=>{
  for(const audio of main.querySelectorAll('.lpTrack audio')){
   audio.pause();audio.onloadedmetadata=null;audio.ontimeupdate=null
   audio.removeAttribute('src');audio.load()
  }
 }
 stop=release
 // 每次重绘先停止播放，避免切题后音频仍在后台继续。
 function draw(){
  release()
  const r=rows[index]
  if(!order.has(index))order.set(index,crypto.getRandomValues(new Uint8Array(1))[0]%2)
  const tracks=order.get(index)?[...r.tracks].reverse():r.tracks
  const pane=(t,i)=>'<article class="panel pad lpTrack"><h2>录音 '+(i?'乙':'甲')+'</h2>'+
    '<audio preload="none" aria-label="录音'+(i?'乙':'甲')+'" src="./api/audio/'+esc(t.run.mixed)+'" controls></audio>'+
    '<div class="buttons">'+label('从头听','start')+label('只听回答','switch')+'</div>'+
    (reveal?summary(t):'')+'</article>'
  const tools=reveal?'<div class="lpCompare">'+link('report/'+job,'本批报告','jobs','text')+
   (cross?link('report/'+ref,'对比批报告','jobs','text')+link(url(job,'same','AB',r.n),'只听本批'):'')+
   '<label>另一批 <select id="lpJob"><option value="">选择同题任务</option>'+
   app.jobs.filter(j=>j.id!==job&&j.scope==='FIXED'&&j.variants===2&&['COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED'].includes(j.status))
     .map(j=>'<option value="'+esc(j.id)+'" '+(j.id===ref?'selected':'')+'>'+esc(j.title)+'</option>').join('')+
    '</select></label>'+label('对比两批 A 路','A')+label('对比两批 B 路','B')+'</div>':''
  const incomplete=[current,prior].some(j=>['invalid','partial'].includes(j?.listening?.state))
  main.innerHTML=title('同题复听',cross?'同一路线，跨批次复听。揭晓后核对两批实际版本。':'同一批次的两路回答。每题随机排列甲乙，先听录音再看路线。',link('jobs','评测任务','back'))+
   '<div class="lpDeck"><section class="panel pad"><div class="spread"><b>第 '+r.n+' / '+rows.length+' 题</b><span class="small">可配对 '+count+' 题</span></div>'+
    '<h2 class="lpQuestion">'+esc(reveal&&tracks.find(t=>t?.hint?.topic)?.hint.topic||r.title)+'</h2><div class="lpControls"><div class="buttons">'+label('上一题','prev')+
    '<select aria-label="选择题号" id="lpNumber">'+rows.map(x=>'<option '+(x.n===r.n?'selected':'')+' value="'+x.n+'">第 '+x.n+' 题'+(x.round>1?' · 第 '+x.round+' 遍':'')+'</option>').join('')+
    '</select>'+label('下一题','next')+'</div><button type="button" class="primary" data-listen="reveal">'+(reveal?'重新隐藏路线':'揭晓路线与计时')+'</button></div></section>'+
    (r.pairable?'<div class="lpPair">'+tracks.map(pane).join('')+'</div>':empty('这题缺少独立的成对录音',r.same?'两列引用了同一通，不能当两次独立回答。':'输入、遍次或音轨不完整，保留原任务和缺失项。'))+
   (reveal?'<section class="panel pad"><h2>核对范围</h2>'+tools+
     '<p class="small">复查坐标来自本机实播音轨与辅助复核。要点等待从用户末音算到有效回答或必要澄清，空缺不计零。片段最多截取听点前后各两秒。原判与人工记录保持不变。</p>'+
     (incomplete?'<p role="status">部分补充坐标与录音不符或无法读取，已略过。</p>':'')+'</section>':
     '<p class="small">此处不写入听评意见。需要两人独立评分时，使用盲评校准。</p>')+'</div>'
  const root=main.querySelector('.lpDeck')
  root.querySelector('[data-listen="prev"]').disabled=index===0
  root.querySelector('[data-listen="next"]').disabled=index===rows.length-1
  function jump(value){
   index=Math.max(0,Math.min(value,rows.length-1));reveal=false
   history.replaceState(history.state,'','#'+url(job,ref,side,index+1))
   draw()
  }
  root.querySelector('#lpNumber').onchange=e=>jump(+e.target.value-1)
  for(const [i,audio]of [...root.querySelectorAll('audio')].entries()){
   audio.onplay=()=>root.querySelectorAll('audio').forEach(a=>{if(a!==audio)a.pause()})
   const el=audio.closest('.lpTrack'),track=tracks[i]
   const toggle=el.querySelector('[data-listen="switch"]')
   let solo=false
   toggle.disabled=!track.run.assistant
   toggle.onclick=()=>{
    solo=!solo
    audio.pause();audio.onloadedmetadata=null;audio.ontimeupdate=null
    audio.src='./api/audio/'+(solo?track.run.assistant:track.run.mixed)
    toggle.textContent=solo?'听双方':'只听回答'
   }
   const seek=(ms,until)=>{
    const play=()=>{
     audio.onloadedmetadata=null
     audio.currentTime=ms/1000
     audio.ontimeupdate=until==null?null:()=>{
      if(audio.currentTime*1000>=until){audio.pause();audio.ontimeupdate=null}
     }
     audio.play().catch(e=>{if(e.name!=='AbortError')toast('录音暂不可播放')})
    }
    if(audio.readyState)play()
    else {audio.onloadedmetadata=play;audio.load()}
   }
   el.querySelector('[data-listen="start"]').onclick=()=>seek(0)
   const focus=el.querySelector('[data-listen="focus"]')
   if(focus)focus.onclick=()=>seek(...windowMs(anchor(track),track.run.result.durationMs))
  }
  root.onclick=e=>{
   const op=e.target.closest('[data-listen]')?.dataset.listen
   if(op==='prev'||op==='next')jump(index+(op==='next'?1:-1))
   if(op==='reveal'){reveal=!reveal;draw()}
   if(reveal&&(op==='A'||op==='B')){
    const id=root.querySelector('#lpJob').value
    if(!id)return toast('请先选择另一个任务')
    go(url(job,id,op,r.n))
   }
  }
 }
 draw()
}
