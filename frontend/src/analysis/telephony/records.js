import {api,chip,empty,esc,link,routes,rows,state} from '../../ui.js'

const route='validation/phone/'
const pageSize=20

function savedRow(call,page){
 const detail=link(route+call.id+'~'+page,'查看证据','arrow','text')
 const trace=link('trace/'+call.id,'时间轴','wave','text')
 return `<tr>
 <td class="name">${esc(call.title)}<p>${esc(call.batch)}</p></td>
 <td>${esc(routes[call.route]||'电话')}</td>
 <td>${esc(call.slot)} 版 · 第 ${esc(call.roundNo)} 遍</td>
 <td>${state(call.status)}</td>
 <td>${call.measured?chip('有分侧统计','green'):chip('未记录分侧统计')}</td>
 <td>${detail}${trace}</td>
 </tr>`
}

export async function savedCalls(root,page,alive){
 const calls=await api('phone/check/calls?page='+page)
 if(!alive())return
 const previous=page?link(route+'records~'+(page-1),'上一页','back'):''
 const next=calls.length>pageSize?link(route+'records~'+(page+1),'下一页','arrow'):''
 if(!calls.length){
  root.innerHTML=empty(page?'这页没有更多电话':'尚无已存电话',
   '这里列出有结果的电话回放和呼入记录。可从本机回环开始，预检并确认提交后再回来看结果。',
   previous+link('phone','电话接入','phone')+link('validation/phone','查看合成包验证','wave'))
  return
 }
 const items=calls.slice(0,pageSize).map(call=>savedRow(call,page)).join('')
 root.innerHTML=`<section class="panel telRecords">
  <div class="panelHead"><div><h2>已存电话</h2><p>仅列有结果的原始通话，沿用记录不重复计入。</p></div>
  <div class="buttons">${previous}<small>第 ${page+1} 页</small>${next}</div></div>
  ${rows(['题目与批次','线路','版本与遍次','执行状态','证据范围','操作'],items)}
 </section>`
}
