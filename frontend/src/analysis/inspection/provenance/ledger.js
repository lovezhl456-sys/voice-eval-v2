// 明细、CSV、逐题核对文件共用原始投递身份。未知和未投递不能写成新采。
import {esc} from '../../../ui.js'
import {download} from '../../../shared/export.js'
import {scopeFor,facts} from './scope.js'
import {ids} from '../format.js'

export function source(c){
 if(!c?.run)return '缺测'
 if(c.reused)return '引用'
 if(c.failed)return '新投递失败'
 if(c.done)return '新采'
 return '未完成'
}
export function trace(c){
 if(!c)return ''
 const ref=c.origin?ids(c.origin):'未知'
 return '<small class="ix-idline">'+esc(c.side+' · '+source(c)+' · 来源 '+ref+' · 投递 '+(ids(c.run?.id)||'无'))+'</small>'
}
export function record(c,turn){
 if(!c)return null
 const r=c.item.row
 return {number:c.n,fingerprint:r.fingerprint,round:r.round,column:c.side,slot:c.run?.slot,target:c.run?.target,
  run:c.run?.id,source:c.origin,delivery:source(c),input:c.input,status:c.run?.status||'MISSING',verdict:c.v,
  original:r.change,behavior:c.official?.change,reason:c.official?.reason,stamp:c.state?.stamp,checked:!!c.state?.scan,
  turns:c.turns.filter(t=>!turn||t.turn===turn).map(t=>({turn:t.turn,required:t.needsAnswer,endMs:t.endMs,voiceMs:t.voiceMs,
    uncertain:t.uncertain,rubric:t.rule?.revision||0,review:t.human?.revision,lastReview:t.last?.revision,
    human:t.h?.outcome,ratings:t.h?.ratings,playback:t.h?.playback,source:t.source,cueMs:t.usefulMs,keyMs:t.keyMs,
    machine:t.m?.outcome,guarded:t.m?.guarded,reader:c.current?.reader,judge:t.judge?.judge,task:t.judge?.id}))}
}
export function exportProof(ctx,range){
 const {metric,items}=range
 const rows=items.map(e=>({state:e.state,reason:e.reason,turn:e.turn,value:e.value,
  baseline:metric.cross?record(e.before,e.turn):null,
  initial:metric.retry?e.before.item.cells.map(c=>record(c,e.turn)):undefined,
  currentPair:metric.retry?e.cell.item.cells.map(c=>record(c,e.turn)):undefined,
  calls:(metric.paired?e.cell.item.cells:[e.cell]).map(c=>record(c,e.turn))}))
 download('本机核对依据-'+metric.key,{scope:scopeFor(ctx),report:facts(ctx.view),baseline:ctx.prior?facts(ctx.prior):null,
  initial:metric.retry?facts(ctx.first):undefined,
  filters:{state:ctx.filters.state,side:ctx.filters.side,group:ctx.filters.group,reason:ctx.filters.reason||undefined,localSearch:!!ctx.filters.q},
  metric:{distinctInputs:metric.distinct,numeratorUnit:metric.distinct!=null?'组':metric.unit,id:metric.key,title:metric.title,unit:metric.unit,numerator:metric.count,denominator:metric.total,
   excluded:metric.entries.length-metric.total,definition:metric.description,display:metric.display},filtered:rows.length,rows})
}
