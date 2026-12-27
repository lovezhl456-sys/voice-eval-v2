import {esc,link} from '../../../ui.js'
import {ids,info,btn} from '../format.js'
import {sameScope,scopeText} from './scope.js'
import {backTo} from './navigation.js'

export function archiveRows(list,scope,all,offset=0){
 const next=all?'history':'saved'
 const versions=(a,b,k)=>a||b?'A '+esc(a||'未知')+(b?'　'+esc(k||'候选')+' '+esc(b):''):'版本未知'
 const rows=list.filter(item=>all||sameScope(item,scope))
 return '<div class="ix">'+info('当前范围　'+scopeText(scope))+
  '<div class="ix-under">'+btn(all?'saved':'history',all?'只看当前范围':'查看本批其他范围','secondary')+
  (offset?btn(next+':'+(offset-100),'上一页','ghost'):'')+'<small>按保存时间倒序 · 第 '+(offset/100+1)+' 页</small>'+
  (list.length===100?btn(next+':'+(offset+100),'下一页','ghost'):'')+'</div>'+
  (rows.map(x=>'<div class="spread ix-saved" data-scope="'+(sameScope(x,scope)?'match':'other')+'"><div><b>'+esc(x.title)+'</b>'+
   '<p>'+esc(scopeText(x))+' · 判据 '+esc(x.rules||'未知')+'</p><small class="ix-saved-versions">本次 '+versions(x.versionA,x.versionCandidate,x.candidate)+
   (x.baseline?'<br>基线 '+versions(x.priorA,x.priorCandidate,x.candidate):'')+'</small><small>'+
   esc(new Date(x.savedAt||x.created).toLocaleString('zh-CN'))+' · '+ids(x.id)+(String(x.evidenceSchema)==='2'?'':' · 旧版，部分依据未知')+
   '</small></div>'+btn('archive:'+x.id,'查看','text','arrow')+'</div>').join('')||
    info(offset?'已到记录末尾，请返回上一页。':all?'本批尚未保存证据快照。':'当前批次、候选、受检侧和基线组合没有已保存记录。'))+'</div>'
}
export function snapshotHeader(snap,active,preview){
 const s={...snap.scope,targetCount:snap.current?.targetCount,linked:snap.current?.linked}
 const reference=v=>v?esc(v.version||'版本未知')+' · '+esc(v.target||'标识未知'):'未知'
 const versions=(side,label)=>{
  const a=side.calls.find(x=>x.pair?.a?.target)?.pair.a
  const b=side.calls.find(x=>x.pair?.candidate?.target)?.pair.candidate
  return '<div class="ix-fingerprint">'+label+' A · '+reference(a)+
    (side.calls.some(x=>x.pair?.candidate)?'<br>'+label+' '+esc(s.candidate)+' · '+reference(b):'')+'</div>'
 }
 const detail='<p class="ix-fingerprint">批次 '+esc(s.job||'未知')+'　·　基线 '+esc(s.baseline===''?'无':s.baseline||'未知')+'</p>'
 return info((preview?'预览范围　':'保存时范围　')+scopeText(s))+detail+
  (sameScope(s,active)?'':info('与当前选择不同。当前为 '+scopeText(active)+'。以下只展示保存时的范围。','warn')+
   (s.job&&s.candidate&&s.slot&&s.baseline!=null?link(backTo(s),'按保存范围重新查看','back','text'):''))+
  (snap.schema===2?versions(snap.current,'本次')+(snap.baseline?versions(snap.baseline,'基线'):''):
   info('旧记录缺少完整配对、独立输入或修订证据，未知项不按当前数据补齐。','warn'))+
  (!preview?'<div id="ixApplicability" role="status">正在按保存范围复核当前适用性…</div>':'')
}
