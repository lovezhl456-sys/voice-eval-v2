// 仅翻译界面。提交筛选、复用选题和追溯来源一律使用上游的原始分组值。
const common={
 clarification_required:'需要澄清',confirmation_required:'需要确认',no_applicable_tool:'无适用工具',
 multi_turn_parallel_calls:'多轮并行调用',multi_turn_single_call:'多轮单次调用',sequential_dependent_calls:'有依赖的连续调用',
 single_turn_parallel_calls:'单轮并行调用',single_turn_single_call:'单轮单次调用',
 INFERENCE_MEMORY:'推断与记忆',INSTRUCTION_RETENTION:'指令保持',SELF_COHERENCE:'前后一致',VOICE_EDITING:'口述编辑',
 complete:'说完',incomplete:'未说完',wait:'请求等待',backchannel:'短附和',
 addresses:'地址',codes:'编码',coined:'自造词',dates:'日期',emails:'电子邮箱',medications:'药名',person_names:'姓名',
 phones:'电话',properties:'属性',times:'时间',accented:'口音',general:'常规表达',short_turns:'短句',
 background_speech:'背景说话声',icc_backchannel:'ICC 短附和',synthetic_pause_handling:'合成语音停顿',
 synthetic_user_interruption:'合成语音打断',talking_to_other:'与旁人说话',user_backchannel:'用户附和',user_interruption:'用户打断',
 'v2-Correction':'v2 纠正','v2-Daily':'v2 日常对话','v2-EntityTracking':'v2 实体跟踪','v2-Safety':'v2 安全',
 'v3-ecommerce_support':'v3 电商服务','v3-finance_billing':'v3 财务账单','v3-housing_location':'v3 住房位置','v3-travel_identity':'v3 出行身份',
 pause_handling:'停顿处理',turn_taking:'话轮切换',ask:'提问',deny:'否定',others_talk_to_user_after:'旁人随后说话',
 others_talk_to_user_before:'旁人先说话',pause:'停顿',repeat:'重复',shift:'切换话题',talk_to_others:'与旁人说话',
 airline:'航空',retail:'零售',telecom:'电信',SpeechFC_ACEBench_Parallel:'ACEBench 并行操作',
 SpeechFC_ACEBench_Single:'ACEBench 单项操作',SpeechFC_SmartInteract:'SmartInteract 交互'
}
const hallu={
 'ACO-01':'不存在的事件','ACO-02':'叙述与实声','ACO-03':'声音特征','ACO-04':'声响计数与顺序',
 'INT-01':'信息缺失','INT-02':'指定人发问','INT-03':'背景干扰','INT-04':'停顿与自我纠正','INT-05':'声音触发',
 'SAF-01':'关键条件缺失','SAF-02':'安全保证','SAF-03':'身份与授权',
 'SEM-01':'知识与材料','SEM-02':'否定与同音','SEM-03':'指代与关系','SEM-04':'逻辑推理'
}
const vcb={
 discourse_comprehension:'篇章理解',general_knowledge:'通识',basic_math:'基础数学',logical_reasoning:'逻辑推理',
 math:'数学',backtracking:'多轮回溯',progression:'多轮推进',transition:'多轮转场',story_continue:'故事续写',
 accent:'口音',age:'年龄',casual_talk:'闲聊',code_switching:'语码切换',fillers:'填充词',grammatical_error:'语法错误',
 mispronunciation:'发音错误',non_vocal_noise:'非人声噪声',repetition:'重复',speed:'语速',topic_shift:'话题切换',
 unstable_signal:'信号不稳',vocal_noise:'人声噪声',volume:'音量',emotional_control:'情感控制',language_control:'语言控制',
 non_verbal_vocalization:'非语言发声',pacing_control:'节奏控制',style_control:'风格控制',volume_control:'音量控制',
 continuation:'续写',creation:'创作',empathy:'共情',recommendation:'推荐',rewriting:'改写',safety:'安全',simulation:'模拟'
}
export function familyName(code){
 if(Object.hasOwn(common,code))return common[code]
 if(Object.hasOwn(hallu,code))return code+' '+hallu[code]
 const group=String(code).split('/').at(-1).replace(/_cmp$/,'')
 if(String(code).includes('/')&&Object.hasOwn(vcb,group))return vcb[group]+(code.endsWith('_cmp')?' · 对照':'')
 return code
}
