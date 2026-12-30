import {esc,btn,code,note,sec} from '../common.js'

export function timeline(draft,clips,prior){
 let frame=0
 const lines=[],errors=[]
 function pause(ms,name){
  if(!Number.isInteger(ms)||ms<0||ms%20||ms>180000){
   errors.push(name+'应为 20 毫秒的非负整数倍'+(ms>0&&ms<180000?'，可选 '+Math.floor(ms/20)*20+' 或 '+Math.ceil(ms/20)*20+' ms':''))
   return 0
  }
  return ms/20
 }
 for(const [index,step] of draft.steps.entries()){
  const clip=clips.get(step.clipId),name='第 '+(index+1)+' 句'
  const from=frame+pause(step.gapMs,name+'前停顿')
  const ready=clip&&step.text===clip.text
  if(!ready)errors.push(name+' 待绑定录音')
  const frames=ready?clip.frames:0
  const old=prior?.find(x=>x.type==='PLAY'&&x.index===index+1)
  lines.push({name,from,frames,ready,clip:ready?clip:null,delta:old?(from-old.from)*20:null})
  frame=from+frames
 }
 frame+=pause(draft.tailMs,'留听')
 if(!draft.steps.length)errors.push('请增加一段主叫语音')
 if(frame>9000)errors.push('完整流程不得超过 180 秒')
 return {lines,frame,errors}
}
export function projection(t){
 if(t.errors.length)return t.errors.map(x=>note(x,'amber')).join('')
 const time=(x,label,side='')=>'<div class="p-line">'+code(sec(x*20))+'<span>'+esc(label)+'</span>'+side+'</div>'
 return '<div class="p-total"><b>'+sec(t.frame*20)+'</b><small>'+t.frame+' 帧 · 20 ms / 帧</small></div>'+
  '<div class="p-rail" aria-label="主叫时间轴">'+t.lines.map(l=>'<i style="left:'+l.from*100/t.frame+'%;width:'+l.frames*100/t.frame+'%" title="'+esc(l.name)+'"></i>').join('')+'</div>'+
  time(0,'媒体起点')+t.lines.map(l=>time(l.from,l.name+' · '+sec(l.frames*20),l.delta?'<small>'+(l.delta>0?'+':'')+l.delta+' ms</small>':'')).join('')+
  time(t.frame,'请求挂断')+note('主叫开口点从成功应答、媒体协商并确认后的第一帧算起。对端声音只用于观察。')
}
export function stepCard(s,i,clips,count){
 const choices=Array.from(clips.values()).map(c=>'<option value="'+esc(c.id)+'" '+(s.clipId===c.id?'selected':'')+'>'+esc(c.title)+' · '+sec(c.frames*20)+'</option>').join('')
 const name='第 '+(i+1)+' 段'
 return '<div class="p-step" data-step="'+i+'"><div class="spread"><b>'+name+'</b><div class="buttons">'+
  btn('up:'+i,'↑','ghost','',i?'aria-label="上移'+name+'"':'disabled')+btn('down:'+i,'↓','ghost','',i===count-1?'disabled':'aria-label="下移'+name+'"')+
  btn('remove:'+i,'删除','ghost danger')+'</div></div><div class="p-gap"><span>'+(i?'上句结束后停顿':'接通后静默')+'</span>'+
  '<input aria-label="'+name+'前停顿" data-focus="gap-'+i+'" name="gapMs" type="number" min="0" max="180000" step="20" value="'+esc(s.gapMs)+'"> ms</div>'+
  '<label>计划文案<input data-focus="text-'+i+'" name="text" maxlength="500" placeholder="先输入文案，或直接选择已有录音" value="'+esc(s.text)+'"></label>'+
  '<select name="clipId" aria-label="'+name+'录音"><option value="">选择录音</option>'+choices+'</select>'+
  '<p data-duration></p><div class="buttons">'+btn('play:'+i,'试听','text','play')+btn('upload:'+i,'上传 WAV','text','upload')+
  btn('reuse:'+i,'用例录音','text')+btn('synthesize:'+i,'合成','text')+'</div></div>'
}
