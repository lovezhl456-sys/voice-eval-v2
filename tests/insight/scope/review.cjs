const assert=require('node:assert/strict')
const {workspace}=require('./workspace.cjs')

// 同批三列，时序每段 32 题、回答每页 60 题。复核读取只有合成标识，无录音、模型或任务写入。
function mock(data){
 const reads=[]
 data.override=async(route,api,ids,args)=>{
  let json
  if(api==='timing/batches')json=data.batches
  else if(api==='jobs/now'&&(data.single||data.basis)){
   json=data.job('now','B')
   json.paired=!!data.basis
   json.plan.targets=['A']
   if(data.single)json.rows.forEach(row=>delete row.b)
  }else if(api==='timing/review'){
   reads.push(ids)
   if(data.hold)await data.hold(ids)
   json=ids.map(id=>({id,action:parseInt(id.split('-').at(-1))%2?'WAIT':'REPLY'}))
  }else if(api==='answers/available')json={examples:false,speech:false}
  else if(api==='answers/batch/now'){
   json=data.job('now',args.get('candidate'))
   json.variants=3
   json.rows.forEach((row,i)=>{row.group=i%2?'正式':'补充'})
  }else if(api==='answers/scan')json=ids.map(id=>({id,required:true,action:'REPLY',channel:'UNAVAILABLE'}))
  else if(api==='answers/status')json={tasks:[],reviews:[]}
  else return false
  await route.fulfill({json})
  return true
 }
 return reads
}
async function answers({p,q,nav,ready}){
 const change=async(sel,value,expected='#ansCount')=>{
  await q(sel).selectOption(value)
  await ready(expected)
 }
 const state=()=>p.evaluate(()=>['ansPage','ansSlot','ansSide','ansScope','ansGroup','ansOrder','ansSearch'].map(k=>document.getElementById(k).value))

 await nav('labels/answers/now~B','#ansSearch')
 await q('#ansSide').selectOption('B')
 await q('#ansScope').selectOption('all')
 await q('#ansOrder').selectOption('original')
 await q('#ansGroup').selectOption('补充')
 await q('#ansSearch').fill('组合条件无命中')
 assert.equal(await q('#ansCount').innerText(),'本页 0 题次 · 0 通')
 await change('#ansPage','1')
 assert.equal(await q('#ansCount').innerText(),'本页 0 题次 · 0 通')
 assert.equal(await q('[data-op=retest]').count(),0)
 assert.deepEqual(await state(),['1','B','B','all','补充','original','组合条件无命中'])
 assert.ok(!await p.evaluate(()=>[location.hash,JSON.stringify(history.state),JSON.stringify(sessionStorage)].join('').includes('组合条件无命中')))
 await q('#ansSearch').fill('问句 6')
 assert.equal(await q('#ansCount').innerText(),'本页 2 题次 · 2 通')
 await change('#ansSlot','C','.empty')
 assert.match(await q('.empty').innerText(),/B 版不在当前对照/)
 assert.equal(await q('[data-op=retest]').count(),0)
 await p.goBack();await ready('#ansCount')
 await q('#ansSide').selectOption('A')
 await change('#ansSlot','C')
 assert.deepEqual(await state(),['1','C','A','all','补充','original','问句 6'])
 assert.equal(await q('#ansCount').innerText(),'本页 2 题次 · 2 通')
 await q('[data-op=cross]').click()
 await q('#ansBatchReview [data-save]').waitFor()
 assert.match(await q('#ansBatchReview [data-read]').innerText(),/筛选命中 2 题次/)
 await q('#ansBatchReview details summary').click()
 await q('#ansBatchReview [data-find]').last().click()
 await ready('#ansCount')
 assert.deepEqual(await state(),['1','C','A','all','补充','original','问句 6'])
 assert.match(await q('#ansHead').innerText(),/#63/)
 await q('[data-op=retest]').click()
 await q('#ansRetest [data-mode=eval]').click()
 await ready('#jobName')
 const draft=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('vl-draft')))
 assert.deepEqual(draft.samples,['unit-61','unit-63'])
 assert.deepEqual(draft.targets,[])
 await p.goBack();await ready('#ansCount')
 await change('#ansPage','0')
 assert.equal(await q('#ansCount').innerText(),'本页 0 题次 · 0 通')
 await p.goBack();await ready('#ansCount')
 assert.equal(await q('#ansCount').innerText(),'本页 2 题次 · 2 通')
 await p.reload();await ready('#ansCount')
 assert.equal(await q('#ansCount').innerText(),'本页 2 题次 · 2 通')
 assert.equal(await q('#ansSearch').inputValue(),'')
 await change('#ansPage','0','.empty')
 assert.match(await q('.empty').innerText(),/原文仅在当前标签页/)
 assert.equal(await q('[data-op=summary]').count(),0)
 await q('.empty a').first().click();await ready('#ansCount')
 assert.equal(await q('#ansCount').innerText(),'本页 60 题次 · 120 通')
}
async function timing({p,q,nav,ready,context,data},reads){
 const start='labels/timing/now~B'
 const on=async(n,selector='#tvCount')=>{
  await q('#tvPage').selectOption(n)
  await ready(selector)
 }
 const rows=()=>q('#tvList button').evaluateAll(xs=>xs.map(x=>+x.dataset.n+1))
 const blocked=async()=>{
  for(const id of ['tvSummary','tvDownload'])assert.ok(await q('#'+id).isDisabled())
 }
 await nav(start,'#tvCount')
 await q('#tvType').selectOption('WAIT')
 await q('#tvPair').selectOption('unknown')
 await q('[data-filter=review]').click()
 await q('#tvQuery').fill('问句 3')
 assert.deepEqual(await rows(),[3,31])
 reads.length=0
 await on('1')
 assert.deepEqual(await rows(),[33,35,37,39])
 assert.equal(await q('#tvScope').innerText(),'本页命中 4 / 32 题次 · 同题共 8 通')
 assert.deepEqual(reads.flat(),data.job('now').rows.slice(32).flatMap(r=>[r.a.id,r.b.id]))
 assert.ok(p.url().includes('local=1')&&!decodeURIComponent(p.url()).includes('问句'))
 const closed=await context.newPage()
 await closed.goto(p.url());await ready('#tvBody .empty',closed)
 assert.match(await closed.locator('#tvBody').innerText(),/没有原搜索词/)
 for(const id of ['tvPage','tvSlot','tvDownload','tvSummary'])assert.ok(await closed.locator('#'+id).isDisabled())
 await closed.locator('#tvBody a').click();await ready('#tvCount',closed)
 assert.equal(await closed.locator('#tvCount').innerText(),'32 / 32 题')
 await closed.close()
 await q('#tvList button').last().click()
 await on('all')
 assert.deepEqual(await rows(),[3,31,33,35,37,39])
 assert.equal(await q('#tvList [aria-pressed=true]').getAttribute('data-n'),'38')
 await q('#tvSlot').selectOption('C');await ready('#tvCount')
 assert.equal(await q('#tvPage').inputValue(),'all')
 assert.equal(await q('#tvSlot').inputValue(),'C')
 assert.equal(await q('#tvType').inputValue(),'WAIT')
 assert.equal(await q('#tvPair').inputValue(),'unknown')
 assert.equal(await q('.tvStats [aria-pressed=true]').getAttribute('data-filter'),'review')
 assert.equal(await q('#tvQuery').inputValue(),'问句 3')
 assert.deepEqual(await rows(),[3,31,33,35,37,39])
 const [download]=await Promise.all([p.waitForEvent('download'),q('#tvDownload').click()])
 const raw=await require('node:fs/promises').readFile(await download.path(),'utf8')
 await download.delete()
 assert.ok(!raw.includes('问句'))
 assert.deepEqual(JSON.parse(raw).items.map(x=>x.slot),Array(6).fill(['A','C']).flat())
 await q('#tvQuery').fill('未命中')
 await on('0')
 assert.deepEqual(await rows(),[]);await blocked()
 assert.equal(await q('#tvScope').innerText(),'本页命中 0 / 32 题次 · 同题共 0 通')
 await p.reload();await ready('#tvCount')
 assert.deepEqual(await rows(),[]);await blocked()
 await q('#tvReset').click()
 assert.equal((await rows()).length,32)
 await q('#tvType').selectOption('WAIT')
 // 换段的双轨请求挂起时后退，再切全批。旧响应不得回写页面，亦不得继续发下一组。
 let release,started
 const held=new Promise(resolve=>{release=resolve})
 const waiting=new Promise(resolve=>{started=resolve})
 data.hold=async()=>{data.hold=null;started();await held}
 await q('#tvPage').selectOption('1')
 await Promise.race([waiting,p.waitForTimeout(4000).then(()=>{throw Error('第二段读取未开始')})])
 try{
  await p.goBack();await ready('#tvCount')
  assert.equal((await rows()).length,16)
  assert.equal(await q('#tvType').inputValue(),'WAIT')
  await q('#tvQuery').fill('问句 3')
  await on('1')
  await on('all')
 }finally{release()}
 const count=reads.length
 await p.waitForLoadState('networkidle')
 assert.equal(reads.length,count)
 assert.deepEqual(await rows(),[3,31,33,35,37,39])
 await q('#tvClear').click()
 assert.equal((await rows()).length,64)
 for(const suffix of ['~~77?type=WAIT','~~1?type=gone','~~1?filter=gone','~~1?pair=gone','~missing~1']){
  const prior=reads.length
  await nav(start+suffix,'#tvBody .empty')
  await blocked()
  assert.equal(reads.length,prior)
 }
 data.single=true
 await nav(start+'~~1?pair=unknown','#tvBody .empty')
 assert.match(await q('#tvBody').innerText(),/配对条件/)
 await blocked()
 data.single=false
 // 引用旧基线时只配置一个新目标，仍是两侧配对，不能误判为单路。
 data.basis=true
 await nav(start+'~~1?type=WAIT&pair=unknown','#tvCount')
 assert.equal(await q('#tvPair').inputValue(),'unknown')
 assert.equal((await rows()).length,16)
 data.basis=false
 data.wrong=true
 await nav('labels/timing/now~C~~1?type=WAIT','main .empty')
 assert.match(await q('main .empty').innerText(),/对照版本/)
 assert.equal(await q('#tvDownload').count(),0)
 data.wrong=false
}
async function repeated(){
 const desk=await workspace(32,2)
 const {p,nav,q,ready,errors}=desk
 try{
  mock(desk.data)
  await nav('labels/timing/now~B','#tvCount')
  await q('#tvType').selectOption('WAIT')
  await q('#tvPage').selectOption('all');await ready('#tvCount')
  assert.equal(await q('#tvCount').innerText(),'32 / 64 题')
  await q('#tvSummary').click()
  assert.match(await q('#timingSummary .hint').innerText(),/32 题次，带入同题的 64 通/)
  await q('[data-act=reviewDraft]').click()
  await ready('#jobName')
  const draft=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('vl-draft')))
  assert.deepEqual(draft.samples,Array.from({length:16},(_,i)=>'unit-'+(2*i+1)))
  assert.deepEqual(draft.targets,[])
  assert.deepEqual(errors,[])
 }finally{await desk.close()}
}
async function run(){
 const desk=await workspace(64)
 try{
  const reads=mock(desk.data)
  await answers(desk)
  await timing(desk,reads)
  assert.deepEqual(desk.errors,[])
 }finally{await desk.close()}
 await repeated()
 console.log('通过时序与回答复核先筛后翻页、组合条件、三列、全批、清空、历史恢复、缺失条件拦截、乱序读取、引用基线与两遍去重。')
}
run().catch(e=>{console.error(e);process.exitCode=1})
