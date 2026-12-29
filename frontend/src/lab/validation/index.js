import {api,app,button,busy,date,empty,esc,icon,link,main,title} from '../../ui.js'
import {bindSave,openHistory} from './history.js'
import {chooseLoopback} from './loopback.js'

// 路由只加载当前专项的页面模块。离开对听页时同步停止声音并释放临时地址。
let release
const sections={
 media:{name:'重放与回归',icon:'repeat',description:'用合成投递还原收包、撤回和写轨次序。实验与正式通话、评分和费用分开。',load:()=>import('../../replay/index.js'),entry:'workspace'},
 phone:{name:'电话验证',icon:'phone',description:'核对信令、媒体包与实际起声。合成包和已存通话分开查看。',load:()=>import('../../analysis/telephony/index.js'),entry:'telephony'},
 fulfillment:{name:'业务履约',icon:'check',description:'核对客户授权、工具写入和实际告知。沙箱操作不连接真实业务。',load:()=>import('../fulfillment/index.js'),entry:'fulfillment'},
 perturbation:{name:'同源干扰',icon:'wave',description:'同一段录音只改变一种条件，对比两种本地检测方法。试算不计入正式成绩。',load:()=>import('../perturbation/index.js'),entry:'perturbation'}
}

export function leaveValidation(){
 release?.()
 release=null
}

function tabs(selected){
 return '<div class="trialTabs" role="group" aria-label="专项验证类型">'+
  Object.entries(sections).map(([key,item])=>
    `<a href="#validation/${key}" ${key===selected?'aria-current="page"':''}>${icon(item.icon)}${item.name}</a>`
  ).join('')+'</div>'
}

function actions(kind,readOnly){
 if(kind==='media')return link('validation/media/new','新建场景','add','primary')
 if(kind==='phone')return '<button type="button" data-loop>'+icon('repeat')+'本机回环验证</button>'
 const history='<button type="button" data-history>'+icon('archive')+'试验记录</button>'
 if(readOnly)return history+link('validation/'+kind,'新建试验','add','primary')
 return history+'<button type="button" class="primary" data-save disabled>保存结果</button>'
}

export async function validation(kind='phone',id='',rev){
 if(!app.admin){
  main.innerHTML=empty('专项验证需要管理权限','请先验证本实例的管理权限。',button('unlock','管理授权','gear'))
  return
 }
 if(!Object.hasOwn(sections,kind))throw new Error('请从专项验证选择试验类型')
 const current=sections[kind]
 const savedId=kind!=='media'&&id.startsWith('saved~')?id.slice(6):''
 const [screen,saved]=await Promise.all([
  current.load(),savedId?api('trials/'+kind+'/'+encodeURIComponent(savedId)):null
 ])
 if(app.revision!==rev)return
 release=screen.leavePerturbation||screen.leaveMedia
 const stamp=saved?`<div class="trialStamp"><strong>${esc(saved.title)}</strong>
  <span>${date(saved.created)} 保存 · 只读记录</span></div>`:''
 const readOnly=!!saved||kind==='fulfillment'&&!!id
 main.innerHTML=title('专项验证',current.description,actions(kind,readOnly))+
  tabs(kind)+stamp+'<div id="validationBody" aria-live="off"></div>'
 const history=main.querySelector('[data-history]')
 if(history)history.onclick=()=>busy(history,()=>openHistory(kind,current.name,rev))
 const loop=main.querySelector('[data-loop]')
 if(loop)loop.onclick=chooseLoopback
 const control=main.querySelector('[data-save]')
 const enableSave=control?bindSave(control,kind,rev):()=>{}
 await screen[current.entry](saved?'':id,{saved,enableSave},rev)
}
