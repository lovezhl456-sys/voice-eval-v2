package cn.voicelab.labeling;

import java.util.regex.Pattern;

// 连续复核才有前后发言、停顿和对侧证据。这里的提示不回写机器预标或审核结果。
final class TurnContext {
    private TurnContext(){}
    private static final Pattern QUOTED=Pattern.compile("[“”「」‘’《》\"']|说过|他说|她说|老师说|比如|例如|怎么说|这个词|这句话|意思是|什么意思|怎么写|怎么念|怎么翻译");
    private static final String PREFIX="(?:我希望你(?:能)?|麻烦你?|请你?|你(?:能不能|能|可以)?|能不能|能|可以)?(?:现在|先|暂时|马上|赶紧)?";
    private static final Pattern REQUEST=Pattern.compile(PREFIX+"(?:"
            +"让我们?(?:先来?|来)?(?:说|讲)(?:一句|两句|一下|完(?:再回答|再说|再继续)?)?|听我(?:说|讲)(?:一句|两句|完再回答)?|"
            +"(?:别|不要|不用|不必)(?:再)?(?:继续(?:讲|说|解释|回答)?|往下(?:说|讲)|插嘴|出声|唠叨|叨叨|说话|讲|说|聊)|"
            +"(?:停一停|停一下|停下来|闭嘴|安静一下|打住)|(?:停止|暂停)(?:你的|目前的|当前的)?(?:讲述|播音|播报|回答|解说|发言|输出)"
            +")(?:了|啦|吧)?(?:吗|好吗|可以吗)?");
    private static final Pattern SWITCH=Pattern.compile("(?:算了|那|我们|我)?(?:先|暂时)?(?:"
            +"(?:别|不要|不想)(?:再)?(?:说|讲|聊|讨论)(?:这个|那个|这些|这个话题)(?:啦|了|吧)?|"
            +"对.{1,14}(?:不太|没有|不)感兴趣了|不如(?:咱们|我们)?(?:聊聊|谈谈|说说).{1,20})");
    private static final Pattern AGREEMENT=Pattern.compile("[哦啊嗯哎诶]{0,2}(?:"
            +"是{2,4}|那是[啊呀]|就是(?:的|这样)|原来(?:是)?这样|没错就是这样|有同感|有理|真有道理|"
            +"(?:果真|确实|应该)如此|当然|肯定(?:的)?|应该没错|这个对|太对了|"
            +"(?:你)?(?:讲|说)[的得](?:很|真|太)?(?:对|好|不错|有道理|一点都没错)(?:了)?|"
            +"可以理解|听进去了|嗯(?:呐|呢))"
            +"(?:呀|啊|哦|呢|啦|吧)?");
    private static final Pattern HANGING=Pattern.compile("(?:无法|其他|其它|关于|沿着|一般来说|与此同时|一方面|不管|无论|尽管|我希望能|我说的是)$");
    private static final Pattern DEPENDENT=Pattern.compile("(?:因为|尽管|虽然|沿着|根据|对于).{1,4}$");
    private static final Pattern NEW_TURN=Pattern.compile("^(?:我觉得|我认为|好的|对[，,]|请问|另外|还有|[你您](?:觉得|认为|怎么看|还|能|会|知道|想))");
    private static final Pattern INTRO=Pattern.compile("哎呀|算了|好了|行了|够了|喂|等等|不是|我有事|麻烦你");
    private static final Pattern ASK=Pattern.compile("(?:请问)?(?:如何|怎么|为何|为什么)(?:你|我们?|人们|大家)?(?:总是?|要|能|可以)?(?:用|让|把|选择|看待|评价|判断|提高|改善|避免|理解|解释|解决|确定|查询)");
    static boolean unfinished(String text){
        String plain=Labels.normal(text);
        return HANGING.matcher(plain).find()
                ||DEPENDENT.matcher(plain).find()&&!text.endsWith("？")&&!text.endsWith("?");
    }
    static boolean questionLead(String first,String next){
        return ASK.matcher(Labels.normal(first)).matches()&&Labels.normal(next).length()>=3
                &&!NEW_TURN.matcher(next.strip()).find();
    }
    static String extraCue(String text,int duration){
        if(text.isBlank()||QUOTED.matcher(text).find())return "";
        var clauses=text.strip().split("[，,。！!、；;…]+");
        for(int i=0;i<Math.min(clauses.length,2);i++){
            if(i==1&&!INTRO.matcher(Labels.normal(clauses[0])).matches())break;
            String phrase=Labels.normal(clauses[i]);
            if(REQUEST.matcher(phrase).matches())return "STOP";
            if(!text.contains("？")&&!text.contains("?")&&SWITCH.matcher(phrase).matches())return "STOP";
        }
        if(duration>2000||text.contains("？")||text.contains("?"))return "";
        return AGREEMENT.matcher(Labels.normal(text)).matches()?"CONTINUE":"";
    }
}
