// 来源说明与库内统计分离。只提供公开链接，不在浏览或筛选时访问上游。
const hf=(repo,summary,detail)=>({url:'https://huggingface.co/datasets/'+repo,summary,detail,repo,host:'Hugging Face'})
const gh=(repo,summary,detail)=>({url:'https://github.com/'+repo,summary,detail,repo,host:'GitHub'})
export const sources={
 audiofc:hf('LiquidAI/audio-fc','判断何时要调用工具、追问或确认。','覆盖单次、并行、连续依赖调用，以及没有合适工具的请求。'),
 audiomc:hf('ScaleAI/audiomc','检查多轮对话中能否记住前文、遵循指令并按要求修改。','一题可以包含多段用户语音。重点观察对话记忆、指令保持、前后一致和口述编辑。'),
 easyturn:hf('ASLP-lab/Easy-Turn-Testset','区分说完、没说完、要求等待和短附和，检查是否抢答。','真人录音和合成语音分别统计，适合先定位哪类停顿最易误触发。'),
 entity:gh('sierra-research/tau2-bench','核对姓名、地址、日期、编码等口述信息能否被准确收集。','来自 τ² 的实体采集任务。题目给出目标信息，适合检查澄清和确认过程。'),
 eot:hf('livekit/eot-bench-data','判断用户是否已经说完，比较短句、口音和常规表达。','按语言和场景拆分，便于检查话轮结束判断在不同语言中的表现。'),
 fdb:gh('DanielLin94144/Full-Duplex-Bench','检查句中停顿时会不会抢答，以及被插话后能否及时让话。','本库合并多个版本，另含附和、背景人声、纠正和多轮任务。纯剧本需要补录或绑定语音。'),
 fdbzh:hf('Soul-AILab/SoulX-Duplug-Eval','用中文合成语音检查停顿、轮流说话、附和和打断。','取自 SoulX-Duplug-Eval 的 Full-Duplex-Bench-zh 子集，按原始时间线还原交互。'),
 hallufdb:hf('wxzyd123/HalluFDB','成对比较正常与干扰场景，检查误听、误答和多余回应。','仅收录中文部分。两种条件各计一条，可同时准备配对题，逐对复听差异。'),
 humdial:hf('ASLP-lab/HumDial-FDBench','用真人对话检查追问、否定、换话题和对旁人说话时的反应。','保留完整场景中的等待、附和和重复等行为，需要结合上下文确定应答对象。'),
 seatau:gh('SEACrowd/SEATauBench','用多语言客服剧本检查航空、零售和电信业务办理。','本库收录任务定义，包含多种东南亚语言。可先查看业务目标，再为题目准备语音。'),
 speechfc:hf('FunAudioLLM/SpeechFCEval','根据中文口语请求选择工具，覆盖单个操作和并行操作。','包含单项、并行与 SmartInteract 任务。工作台只核对口头选择，不执行真实业务。'),
 tauvoice:gh('sierra-research/tau2-bench','检查语音客服能否在多轮交互中完成航空、零售和电信任务。','取自 τ² 的语音任务定义。本库保存多语言场景和目标，语音评测前需准备录音。'),
 vcb:hf('tencent/VCB-Bench','用中文口语问答检查知识、推理和多轮上下文理解。','一条多轮题可能含多段用户录音。未标明录制方式的材料单独统计。')
}

const languages={ar:'阿拉伯语',de:'德语',en:'英语',es:'西班牙语',fr:'法语',hi:'印地语',id:'印尼语',it:'意大利语',
 ja:'日语',ko:'韩语',nl:'荷兰语',pt:'葡萄牙语',th:'泰语',tl:'他加禄语',tr:'土耳其语',vi:'越南语',zh:'中文'}
export const languageName=code=>Object.hasOwn(languages,code)?languages[code]:code
export const fmt=n=>n.toLocaleString('zh-CN')
const add=(map,key,n)=>map.set(key,(map.get(key)||0)+n)
export function aggregate(facets){
 const result=new Map()
 for(const f of facets){
  if(!result.has(f.suite))result.set(f.suite,{id:f.suite,total:0,audio:0,clips:0,review:0,
   languages:new Map(),groups:new Map(),recordings:new Map(),revisions:new Set()})
  const s=result.get(f.suite),n=Number(f.n)
  s.total+=n
  s.audio+=Number(f.audio??0)
  s.clips+=Number(f.clips??0)
  s.review+=Number(f.review??0)
  add(s.languages,f.lang,n)
  add(s.groups,f.family,n)
  if(f.recording)add(s.recordings,f.recording,n)
  if(f.revision)s.revisions.add(f.revision)
 }
 return result
}
