import {chip,esc} from '../../../ui.js'
import {groups} from '../data.js'
import {ids} from '../format.js'
import {pageSize} from '../range/selection.js'
import {reasons,sourceLabel} from './eligibility.js'
import {titles,redacted} from './coverage.js'

export const button=(act,label,cls='',disabled=false)=>`<button type="button" class="${cls}" data-pair="${act}"${disabled?' disabled':''}>${esc(label)}</button>`
export function scopeLine(s){
 const {view:v,filters:f,range,side}=s.ctx
 return esc(v.job.title)+' · '+ids(v.job.id)+' · A 对 '+esc(v.candidate)+' · 受检 '+(side==='b'?v.candidate:'A')+
  ' · '+esc(range.metric.title)+' · '+({hit:'命中',in:'纳入的其他项',out:'排除'}[f.state]||'全部')+
  (f.group?' · '+esc(groups[f.group]):'')+(f.reason?' · '+esc(reasons[f.reason]):'')+(f.q?' · 已按本页搜索':'')
}
export function stateOf(r){
 if(r.blocked)return r.blocked
 if(r.stale)return '修订后需重核'
 if(r.missingRule)return '要点待核'
 if(r.both)return '双侧明确'
 return r.one?'仅一侧明确':'双侧待核'
}
export function linked(source){
 if(!source)return '无标注依据'
 if(source.approved)return '语义已核准 v'+source.approved
 return source.draft?'语义草稿 · 未核准':sourceLabel[source.state]||'待核对'
}
const tableRow=r=>{
 const {item,source}=r
 const cues=r.blocked?'—':r.sides.filter(s=>s.cue).map(s=>s.c.side).join('、')||'手动定位'
 const risks=[source?.warning?'用户选区':'',source?.gap?'语义缺项':'',r.tail?'助手结尾':''].filter(Boolean)
 return `<tr data-number="${item.n}"><td><b>第 ${item.n} 题</b> · 第 ${item.row.round} 遍 <small>${esc(groups[item.group])}</small></td>
 <td>${esc(item.second?.official?.reason||item.behavior||'暂无原判')}</td>
 <td>${esc(linked(source))}</td><td>${cues}</td><td>${risks.join('、')||'—'}</td>
 <td>${chip(stateOf(r),r.both?'green':r.stale?'amber':'')}</td><td>${button('open:'+item.n,'核对','secondary')}</td></tr>`
}
export function list(s){
 const {buckets:b,totals:t,inputs,runs}=s.stats
 const a=b[s.filter],n=b.all.length
 const last=Math.max(1,Math.ceil(a.length/pageSize))
 s.page=Math.max(1,Math.min(last,s.page))
 const visible=a.slice((s.page-1)*pageSize,s.page*pageSize)
 const group=keys=>keys.map(k=>`<button type="button" aria-pressed="${s.filter===k}" data-pair="filter:${k}">
  ${titles[k]} <b>${b[k].length}${['both','original'].includes(k)?' / '+n:''}</b></button>`).join('')
 return `<section class="pr-list">
 <div class="pr-bar"><div><small>${scopeLine(s)}</small><h3>当前范围 ${n} 题次 · 原报告行为共同可判 ${s.ctx.m.known.display}</h3></div>
 <div class="buttons">${button('export','脱敏导出')}${button('refresh','更新依据')}${button('back','返回原报告','ghost')}</div></div>
 <div class="pr-totals">${group(['original','both','overlap','added','missing'])}</div>
 <div class="pr-tags">${group(['all','bothCues','oneCue','manual','warning','gap','tail','stale','capture','blocked'])}</div>
 <div class="pr-tags">${group(['open','one','neither','rubric','draft','approved','bothLocal','complete'])}</div>
 <div class="pr-tags">${group(['previous','fresh','expired'])}<small>按进入时题次比较。各项可重合，点数字查名单。</small></div>
 <details class="pr-math"><summary>核对口径 · ${inputs} 个独立输入，${runs} 个原投递，${t.referenced} 处引用</summary>
 <p>每题次的全部需答轮都要对应同一版人工要点。明确的负面意见也计入，机器听点、旧意见、待核及无须应答均不计。仅人工补足排除原规则已判。仍缺判断取原规则与人工都未覆盖的题次。</p>
 <p>计划列共 ${t.calls} 通，执行失败 ${t.failed} 通，有原时序依据 ${t.timing} 通。按原投递去重，${t.turns} 个可读需答轮中人工明确 ${t.explicit}，其中有效或必要澄清 ${t.positive}。</p>
 <p>这 ${t.turns} 轮的播出完整性单独计算。完整 ${t.complete}，结尾缺失 ${t.cut}，无实播 ${t.none}，完整性待核 ${t.pending}，尚无当前意见 ${t.unmarked}。不改变原判、盲评或正式验收。</p></details>
 <div class="pr-bar"><b tabindex="-1" id="prCount">${titles[s.filter]} · ${a.length} 题次</b><div class="buttons">
 ${button('continue','连续核对 '+a.length+' 题次','primary',!a.length)}${button('clear','清空缺口筛选','ghost')}</div></div>
 ${a.length?`<div class="pr-scroll"><table><thead><tr><th>原题次</th><th>原判与原因</th><th>同题要点</th><th>内容候选</th><th>复听提示</th><th>人工进度</th><th>复听</th></tr></thead>
 <tbody>${visible.map(tableRow).join('')}</tbody></table></div>
 <div class="pr-pages">${button('page:-1','上一页','',s.page===1)} 第 ${s.page} / ${last} 页 ${button('page:1','下一页','',s.page===last)}</div>`:
 '<p class="pr-zero">本项没有题次。可清空缺口筛选或返回原报告。</p>'}</section>`
}
export function download(stats){
 const a=document.createElement('a')
 a.download='双侧人工补证-脱敏.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify(redacted(stats),null,2)],{type:'application/json'}))
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
