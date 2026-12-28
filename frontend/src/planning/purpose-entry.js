import {app,draft,plans,fail} from '../ui.js'

// 普通草稿默认不读历史或试算投递，只在用户展开时加载模块。
export function attachPurpose(host,panel,replan,onFacts){
 if(!host)return null
 const rev=app.revision
 let instance
 async function start(){
  const {mount}=await import('./purpose/index.js')
  if(!host.isConnected||app.revision!==rev)return
  return instance??=mount(host,panel,replan,onFacts)
 }
 host.querySelector('[data-toggle]').onclick=()=>start().then(x=>x?.open()).catch(fail)
 const active=()=>instance||plans.info.purpose||draft.basis||draft.selection
 return {
  sync(){if(instance)instance.sync();else if(active())start().catch(fail)},
  async verify(input,p){
   if(!active())return ''
   const panel=await start()
   if(!panel)throw Error('当前计划已变化，请重新预检。')
   return panel.verify(input,p)
  }
 }
}
