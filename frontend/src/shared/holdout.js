// 首测按录音组计，每次执行的版本、遍次和补发量另算。
export function holdoutNote(x,preview=false){
 if(!x||![x.samples,x.grouped,x.groups,x.fresh,x.seen,x.overlap,x.unknownSpeakers].every(v=>Number.isSafeInteger(v)&&v>=0))return ''
 const canProtect=preview&&/^[a-f0-9]{64}$/.test(x.stamp)
 const note=[x.samples>x.grouped?(x.samples-x.grouped)+' 题未划为留出':'',
  x.grouped>x.groups?'有 '+(x.grouped-x.groups)+' 道同组题，不能重复算作新样本':'',
  x.overlap?x.overlap+' 组与本批其他组或历史回放共享原声、片段或说话人代号，不能视作独立新录音':'',
  x.unknownSpeakers?x.unknownSpeakers+' 题未登记说话人，无法确认跨说话人的效果':''
 ].filter(Boolean).join('。')
 const prompt=canProtect?'<label class="inline"><input type="checkbox" name="protectHoldout" checked>只在这些录音组仍未使用时提交</label>':
  preview?'<p class="small">当前范围含旧题、同源题或历史对照。请按混合回归解读，首测请单独选取未使用的留出组。</p>':''
 return `<div class="hint cohortNote"><b>${preview?'留出组预检':x.protectedRun?'提交时已核对首次使用':'提交时的留出组记录'}</b>
  <p>本批 ${x.groups} 个留出组 · ${x.overlap||preview?'组内未用':'首次使用'} ${x.fresh} 组 · 此前已用 ${x.seen} 组</p>
  ${note?'<small>'+note+'。</small>':''}${prompt}</div>`
}
