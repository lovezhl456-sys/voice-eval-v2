const assert=require('node:assert/strict')
const {readFile}=require('node:fs/promises')
const {workspace}=require('./workspace.cjs')
const records='insight/now/B?tab=records&metric=unknown&state=hit'
const verify='insight/now/B?tab=verify&side=b&base=base'
const expect=async(el,re)=>assert.match(await el.innerText(),re)
async function download(p,control){
 const [file]=await Promise.all([p.waitForEvent('download'),control.click()])
 const csv=await readFile(await file.path(),'utf8')
 await file.delete()
 return csv.split('\r\n').slice(1).map(row=>row.match(/^"(\d+)","(\d+)","([^"]+)"/).slice(1))
}
async function ledger({p,q,ix,data,nav,ready,context,confirm}){
 await nav(records,'#ixTable')
 const rows=()=>q('#ixTable [data-row-key]').evaluateAll(xs=>xs.map(x=>x.dataset.rowKey))
 await expect(q('#ixCount'),/当前 41 题次/)
 assert.equal(await q('#ixSide').count(),0)
 const exported=await download(p,ix('download'))
 assert.deepEqual(exported,Array.from({length:41},(_,i)=>[String(i+1),'1','A 对 B']))
 await ix('page:2').press('Enter')
 assert.ok(await q('#ixTable tr:focus').count())
 await ix('page:3').press('Space')
 await p.reload()
 await ready('#ixTable')
 assert.equal((await rows()).length,5)
 assert.ok(await q('#ixTable tr:focus').count())
 await q('#ixGroup').selectOption('WAIT')
 const keys=await rows()
 assert.equal(keys.length,17)
 await expect(q('#ixCount'),/17 题次 .*17 题/)
 const last=q('#ixTable a').last(),href=await last.getAttribute('href')
 await last.focus()
 await last.press('Enter')
 await ready('.traceReturn')
 await p.goBack()
 await ready('#ixTable')
 assert.deepEqual(await rows(),keys)
 assert.equal(await p.evaluate(()=>document.activeElement.getAttribute('href')),href)
 await p.reload()
 await ready('#ixTable')
 assert.deepEqual(await rows(),keys)
 assert.equal(await p.evaluate(()=>document.activeElement.getAttribute('href')),href)
 assert.deepEqual(await download(p,ix('download')),exported.slice(0,17))
 assert.match(await confirm('draft'),/17 题次.*17 题/)
 const search=q('#ixSearch')
 await search.fill('合成问句 12')
 // 同一帧核对刚写入的清单、私有条件和历史地址，避免读取导航通知前的旧地址。
 const {local,stored,term}=await p.evaluate(()=>({local:location.href,stored:history.state.inspection.path,term:history.state.inspection.search}))
 assert.equal(new URL(local).hash,stored)
 assert.equal(term,'合成问句 12')
 await p.waitForURL(local,{waitUntil:'commit'})
 assert.ok(local.includes('local=1')&&!decodeURIComponent(local).includes('合成问句'))
 await p.reload()
 await ready('#ixTable')
 assert.equal(await search.inputValue(),'合成问句 12')
 assert.equal((await rows()).length,1)
 const other=await context.newPage()
 await other.goto(local)
 await ready('#ixLedger',other)
 await expect(other.locator('#ixLedger'),/缺少原搜索条件/)
 assert.equal(await other.locator('[data-ix=draft]').count(),0)
 await other.close()
 await search.fill('#9999')
 assert.ok(await ix('draft').isDisabled()&&await ix('download').isDisabled())
 await search.fill('')
 assert.deepEqual(await rows(),keys)
 for(const [key,msg] of [['swap',/顺序改变/],['removed',/原 17 题次，现 16 题次/],['revision',/依据更新/]]){
  data[key]=key==='revision'?2:true
  await p.reload()
  await ready('.ix-scope-alert')
  await expect(q('.ix-scope-alert'),msg)
  assert.ok(await ix('draft').isDisabled()&&await ix('download').isDisabled())
  if(key==='revision')await ix('acceptRange').click()
  else{
   data[key]=false
   await p.reload()
   await ready('#ixTable')
  }
  assert.ok(await ix('draft').isEnabled())
 }
 console.log('通过 41 题跨页导出、17 题返回与刷新、准确焦点、私有搜索、移出/换序/依据失效拦截。')
}
async function versions({p,q,ix,nav,ready,previews,confirm,data}){
 await nav(verify,'#ixLaneVersion')
 await expect(q('#ixPane'),/B 版原抢答覆盖 2 \/ 2/)
 await q('#ixVersion').selectOption('C')
 await ready('#ixLaneVersion')
 await expect(q('#ixPane'),/C 版原抢答覆盖 4 \/ 4/)
 await ix('tab:overview').click()
 await expect(q('.ix-notice'),/C 版原抢答新采覆盖 4 \/ 4/)
 await q('.ix-notice button').click()
 assert.match(await confirm('template:focus'),/受检 C/)
 await ix('freeze').click()
 await expect(q('dialog[open]'),/本次 · C 版/)
 assert.deepEqual(previews,[{job:'now',candidate:'C',slot:'C',baseline:'base'}])
 await p.keyboard.press('Escape')
 await ix('saved').click()
 await q('dialog[open]').waitFor()
 assert.deepEqual(await q('dialog .spread b').allTextContents(),['已存C'])
 await p.keyboard.press('Escape')
 await ix('metric:earlyC').click()
 await expect(q('#ixCount'),/4 通/)
 await q('#ixVersion').selectOption('B')
 await ready('#ixCount')
 await expect(q('#ixCount'),/2 通/)
 assert.ok(p.url().includes('metric=earlyB'))
 await ix('metric:failedB').click()
 assert.ok(await ix('draft').isDisabled())
 await ix('tab:verify').click()
 await q('#ixLaneVersion').selectOption('a')
 await ix('tab:records').click()
 assert.ok(p.url().includes('metric=failedA'))
 await ix('tab:overview').click()
 await expect(q('.ix-notice'),/A 版原抢答新采覆盖 1 \/ 1/)
 await nav(records+'&base=gone','#ixLedger')
 await expect(q('#ixLedger'),/基线/)
 await ix('rebase').click()
 await ready('#ixTable')
 data.wrong=true
 await nav('insight/now/C?tab=verify','main :is(h2,h3)')
 await expect(q('main'),/对照列与请求不一致/)
 console.log('通过 三版本 A/B/C 连续换列、受检侧、概览、明细、草稿、快照、零命中和基线失效。')
}
async function races({p,q,ix,nav,ready,data}){
 await nav(records,'#ixCount')
 let sent,release
 const pending=new Promise(resolve=>{sent=resolve})
 const proceed=new Promise(resolve=>{release=resolve})
 data.override=async(route,api,body)=>{
  if(api!=='inspections/read'||!body.detail)return false
  if(body.ids[0].endsWith('unit-1')){sent();await proceed}
  return false
 }
 const calls=q('#ixTable [data-ix^="call:"]')
 await calls.first().click()
 await pending
 await calls.nth(2).click()
 await expect(q('dialog[open] h2'),/第 2 题 · A/)
 release()
 await calls.first().evaluate(el=>new Promise(resolve=>{
  if(!el.disabled)return resolve()
  const observer=new MutationObserver(()=>{if(!el.disabled){observer.disconnect();resolve()}})
  observer.observe(el,{attributes:true})
 }))
 await expect(q('dialog[open] h2'),/第 2 题 · A/)
 await p.keyboard.press('Escape')
 data.override=async(route,api,body)=>{
  if(api!=='inspections/read'||!body.detail)return false
  await route.fulfill({json:[data.state('mismatch')]})
  return true
 }
 await calls.nth(3).click()
 await expect(q('#toast:not([hidden])'),/录音与所选通话不一致/)
 assert.equal(await q('dialog[open]').count(),0)
 data.override=null
 console.log('通过 延迟返回不顶替新录音，通话标识不一致时拒绝打开。')
}
async function plan({p,q,nav,ready,data}){
 const select=id=>q('[data-act="use:'+id+'"]').click()
 await nav('new','#jobName')
 p.once('dialog',d=>d.accept())
 await q('[data-act="clearDraft"]').click()
 await p.waitForFunction(()=>document.querySelector('#jobName')?.value==='')
 await select('full')
 await ready('#planSelection')
 const check=id=>q('#systemChoice input[value="'+id+'"]')
 await check('B').check()
 await check('A').check()
 await q('#jobName').fill('手动命名')
 await select('subset')
 await ready('#setChange')
 const draft=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('vl-draft')))
 const d=await draft()
 assert.equal(d.samples.length,40)
 assert.deepEqual(d.targets,['B','A'])
 assert.equal(d.title,'手动命名')
 await expect(q('#count'),/96 → 80 通/)
 await p.reload()
 await ready('#systemChoice')
 assert.deepEqual((await draft()).targets,d.targets)
 data.targets[1].enabled=false
 await p.reload()
 await ready('#setConflict')
 assert.ok(await q('#preview').isDisabled()&&await check('B').isChecked())
 assert.deepEqual((await draft()).targets,d.targets)
 await check('B').uncheck()
 assert.ok(await q('#preview').isEnabled())
 assert.deepEqual((await draft()).targets,['A'])
 await check('C').check()
 data.targets.splice(2,1)
 await p.reload()
 await ready('[data-act="dropMissingTargets"]')
 await q('[data-act="dropMissingTargets"]').click()
 await ready('#jobName')
 assert.deepEqual((await draft()).targets,['A'])
 assert.deepEqual((await draft()).samples,d.samples)
 console.log('通过 换题保留 A/B 顺序、遍数与标题，重算预留，拦截已停用版本，缺失列可以单独移除。')
}
async function reportSelection({p,q,data,nav,ready}){
 data.wrong=false
 data.samples.forEach(s=>{s.fromLabel=false})
 data.override=async(route,api,body,args)=>{
  if(api!=='jobs/now')return false
  const job=data.job('now',args.get('candidate'))
  await route.fulfill({json:{...job,a:{count:48},b:{count:48},total:144,timed:0}})
  return true
 }
 await nav('report/now/REGRESSED?vs=B','#reportVersions')
 assert.equal(await q('#details tbody tr').count(),5)
 await q('#reportVersions a').last().click()
 await ready('#reportVersions a:last-child.selected')
 assert.ok(p.url().endsWith('/REGRESSED?vs=C'))
 const list=await q('#details tr[data-row-key]').evaluateAll(xs=>xs.map(x=>JSON.parse(x.dataset.rowKey)[0]))
 assert.equal(list.length,5)
 data.swap=true
 await p.reload()
 await ready('[data-scope-change]')
 const repeat=q('[data-act="repeat"]')
 assert.ok(await repeat.isDisabled()&&await q('[data-act="compare"]').isDisabled())
 data.swap=false
 await p.reload()
 await ready('#reportVersions')
 await expect(repeat,/复测 A 对 C/)
 p.once('dialog',d=>d.accept())
 await repeat.click()
 await ready('#jobName')
 const draft=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('vl-draft')))
 assert.deepEqual(draft.targets,['A','C'])
 assert.deepEqual(draft.samples,list)
 data.override=null
 data.samples.forEach(s=>{s.fromLabel=true})
 console.log('通过 原报告换列保留筛选，换序保护生效，草稿只含选中 5 题的 A 和 C。')
}
async function listChanges({p,q,data,nav,ready}){
 const calls=['first','second','third']
 data.override=async(route,api)=>{
  if(api!=='calls')return false
  const json=calls.map(id=>({id,status:'DONE',title:'合成通话',roundNo:1,slot:'A',created:0}))
  await route.fulfill({json})
  return true
 }
 await nav('calls/batch/now','#callFilters')
 const downloadPage=q('[data-act="exportCalls"]')
 assert.ok(await downloadPage.isEnabled())
 await q('#callFilters input').fill('筛选条件')
 await q('#callFilters button').first().click()
 await p.waitForFunction(()=>location.hash.includes('local=1')&&!document.querySelector('main').inert)
 assert.ok(!decodeURIComponent(p.url()).includes('筛选条件'))
 calls[1]='replacement'
 await p.reload()
 await ready('[data-scope-change]')
 await expect(q('[data-scope-change]'),/原 3 通，现 3 通。新增 1，移出 1/)
 assert.ok(await downloadPage.isDisabled())
 assert.equal(await q('#callFilters input').inputValue(),'筛选条件')
 await q('[data-scope-change] button').click()
 assert.ok(await downloadPage.isEnabled())
 await p.reload()
 await ready('#callFilters')
 assert.equal(await q('[data-scope-change]').count(),0)
 data.override=null
 console.log('通过 同页同数量替换通话后暂停导出，明确确认后才采用新清单。')
}
async function run(){
 const env=await workspace()
 try{
  await ledger(env)
  await versions(env)
  await races(env)
  await reportSelection(env)
  await listChanges(env)
  await plan(env)
  assert.deepEqual(env.errors,[])
 }catch(e){
  console.error(env.errors,await env.q('main').innerText().then(t=>t.slice(0,180)))
  throw e
 }finally{await env.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
