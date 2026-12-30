import {app} from '../ui.js'
import {openTab} from './index.js'
import {idText,label} from '../probes/common.js'

let lastTask
export function showPulse(state){
 const node=document.getElementById('probeStatus')
 app.probing=!!state?.id&&app.admin
 if(!app.admin)lastTask=null
 if(app.probing)lastTask=state.id
 node.hidden=!lastTask
 if(!lastTask)return
 node.textContent='拨测 '+idText(lastTask)+' · '+(app.probing?label(state.state)+(state.pending>1?' 等 '+state.pending+' 项':''):'查看结果')
 node.onclick=()=>openTab('probeTask/'+lastTask)
}
