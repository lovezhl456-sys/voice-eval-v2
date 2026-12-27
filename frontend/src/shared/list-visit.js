// 只用当前浏览器历史条目恢复搜索。可分享地址仅携带枚举值、页码和本地条件标志。
export function readVisit(){
 const path=location.hash,params=new URLSearchParams(path.split('?')[1])
 const visit=history.state?.listVisit
 const search=params.has('local')&&visit?.path===path?visit.search:''
 return {params,search,missing:params.has('local')&&!search}
}

function visit(route,filters,search){
 const params=new URLSearchParams()
 for(const [key,value] of Object.entries(filters))if(value)params.set(key,value)
 if(search)params.set('local','1')
 const path='#'+route+(params.size?'?'+params:'')
 return {path,search}
}

// 新范围单独建历史条目，不继承原页的清单签名、滚动位置或通话队列。
export function openVisit(route,filters,search){
 const listVisit=visit(route,filters,search)
 history.pushState({listVisit},'',listVisit.path)
 window.dispatchEvent(new Event('hashchange'))
}

export function saveVisit(route,filters,search){
 const listVisit=visit(route,filters,search)
 const {path}=listVisit
 const state={...history.state,listVisit}
 if(state.voicePosition?.path!==path||history.state?.listVisit?.search!==search)delete state.voicePosition
 history.replaceState(state,'',path)
}

export const missingSearch='当前标签页没有原搜索词。为避免扩大范围，请回到原标签页或清空筛选。'

// 清单签名只含本机记录标识，避免把敏感文本、音频或回答写入历史条目。
// 主动改变筛选时建立新范围。回到原历史条目时，先核对数量、身份和顺序。
export function guardList(host,keys,controls,{changed=false,unit='题次'}={}){
 const previous=history.state?.visibleKeys
 const store=()=>history.replaceState({...history.state,visibleKeys:keys},'')
 const old=host.querySelector('[data-scope-change]')
 old?.remove()
 if(changed||!previous){store();return}
 if(keys.length===previous.length&&keys.every((k,i)=>k===previous[i]))return
 const before=new Set(previous),now=new Set(keys)
 const added=keys.filter(k=>!before.has(k)).length
 const removed=previous.filter(k=>!now.has(k)).length
 const delta=added||removed?'新增 '+added+'，移出 '+removed:'记录顺序已变'
 const message=document.createElement('div')
 message.className='warn'
 message.dataset.scopeChange=''
 message.setAttribute('role','alert')
 message.textContent='清单已变化，原 '+previous.length+' '+unit+'，现 '+keys.length+' '+unit+'。'+delta+'。核对后才能使用新清单。'
 const use=document.createElement('button')
 use.type='button';use.className='secondary';use.textContent='采用当前清单'
 const enabled=controls.filter(el=>el&&!el.disabled)
 for(const el of enabled)el.disabled=true
 use.onclick=()=>{
  store()
  for(const el of enabled)el.disabled=false
  message.remove()
  enabled[0]?.focus({preventScroll:true})
 }
 message.append(use);host.prepend(message)
}
