package cn.voicelab.labeling;

import java.util.Set;
import java.util.regex.Pattern;

// 只给复听方向。语句简短或表达认同不能单独证明对侧正在播报。
final class TurnCue {
    private TurnCue(){}
    private static final String FILLER="[嗯恩哦噢啊唔哈哎诶哼嗷]";
    private static final String PARTICLE="[呢啊呀哇哦嗯噢哈啦嘛嘞呗吧]";
    private static final String ECHO="(?:嗯|对[啊呀的]?|是[啊呀的]|好[啊呀的]?|行|可以)";
    private static final Pattern AGREEMENT=Pattern.compile(FILLER+"{1,4}|"+FILLER+"{0,3}(?:"
        +ECHO+"{2,4}|对的?|是[的了啊呀]?|也[是对]|好[的嘞哇]?|那?行的?|可以的?|没错儿?|(?:真|很|挺)?不错|"
        +"(?:确实|的确|真[的是])(?:是)?(?:这样子?|如此|没错)?|"
        +"(?:我)?(?:知道|知晓|明白|了解|理解|懂|听懂|清楚)了?|(?:你说的)?有(?:点|些)?道理|"
        +"(?:我)?(?:赞同|同意|认同)|(?:你|这么|这样)?说[的得]?(?:真|很|太|挺)?(?:对|没错|不错|好|棒)了?|"
        +"(?:说|讲)(?:的|得)?(?:很|太|非常)?(?:到位|有道理|精彩|中肯|透彻|清楚)|"
        +"(?:说|讲)到(?:点子|心坎)上了?|(?:对|好|棒|妙)极了|原来如此|有意思|(?:请|你)?继续(?:吧|讲|说)?|没问题)"+PARTICLE+"{0,2}");
    private static final Set<String> SHORT=Set.of("yeah","ok","okay","ya","iya","はい");
    private static final String PREFIX="(?:请你?|麻烦你?|拜托你?|希望你(?:能)?|你(?:能不能|能|可以)?|能不能|能否)?(?:现在|马上|立刻|立即|先|暂时)?";
    private static final String END="(?:了|吧|啊)?(?:吗|好吗|可以吗|行吗)?";
    private static final String SPEECH="(?:回答|讲解|输出|播报|说话|讲话|发言|对话|交谈|交流|讨论|聊天|解说|解释|说明|朗读)";
    private static final String HALT="(?:结束|停止|终止|中断|暂停|打住)";
    private static final String TALK="(?:聊|提|说|讲|谈|讨论|解释|回答|介绍)";
    private static final Pattern REQUEST=Pattern.compile(PREFIX+
        "(?:(?:等|停{1,4}|暂停|安静|稍等|等一等|停一停|等等|打住|停下|停下来|静音|闭嘴|住口)(?:下|一下|一?会儿?)?|打断一下|"
        +"安静(?:一?点儿?)|(?:别|不要)(?:再)?(?:吵|打扰)我?|"
        +"(?:需要|就此|到此|可以)?"+HALT+"(?:当前|本次|这次|你的)?"+SPEECH+"|(?:本次|这次)?"+SPEECH+"(?:到此|就此)?"+HALT+"|"
        +"(?:不用|别|不要|不必|不许)(?:再|继续)?多?(?:"+TALK+"|播|说话)(?:下去|了)?|"
        +"(?:先)?听我(?:说|讲)(?:完|一下)?)"+END);
    private static final Pattern SWITCH=Pattern.compile(
        "^(?:算了|还是|那|不过|但是)?(?:咱们|我们|我|你)?(?:先|暂时)?(?:(?:不想|不要|别|不)(?:再|继续)?"+TALK+
        "(?!错|反|漏|话|谎|笑|实话).{0,12}了(?:吧|啊)?$|换(?:一?个|个别的|个新|一?下)?话题|"
        +"对.{1,14}(?:不太|没有|不)感兴趣$|(?:不如|换成)(?:我们|咱们)?(?:聊聊|说说|谈谈)|还是(?:聊聊|说说|谈谈).{1,30}吧$)");
    private static final Pattern REPORTING=Pattern.compile(
        "说过|他说|她说|曾说|这句话|怎么说|这几个字|比如|例如|请问|为什么|如何|什么叫|什么意思|怎么写|[?？]");
    private static final Pattern QUOTE=Pattern.compile("[“”「」‘’《》\"]");
    private static final Pattern OPEN=Pattern.compile(
        "(?:因为|虽然|但是|不过|比如|所以|其实|然后|如果|就是|以及|或者|可能|已经|非常|特别|好像|有点|"
        +"应该|需要|希望|还是|正在|之所以|的话|对于|来说|那个|这个|关于|包括|例如|其中|"
        +"一种|一类|一份|一些|某个|有些|那么|根据|[把被和将在对向与从很就还])$");
    private static final Pattern HALF=Pattern.compile("(?:不仅|不但|一方面|之所以|尽管)[^，,。；;]{0,18}$|"
        +"对[^，,。？！?]{1,16}有什么[？?]?$|[，,](?:感觉|我觉得|我想|就是说|大概|特别)[。…]?$");
    private static final Pattern DIRECTIVE=Pattern.compile("暂停|终止|结束对话|停止|停下|打断|静音|安静|别再|别说|不要说|住口|闭嘴|不要再|别吵|不想听|受不了|没兴趣|不感兴趣");
    private static final Pattern QUESTION=Pattern.compile("吗$|哪(?:些|里|儿)|多少|几点|如何|为什么|怎么样|怎么做|有没有|能否|能不能|什么时候");
    static boolean canProposeReply(String text,int length,Double score){
        if(score==null||score<.82||length<750)return false;
        String plain=Labels.normal(text);
        String clause=text.strip().replaceFirst("[。！!…]+$","");
        if(plain.isEmpty()||DIRECTIVE.matcher(plain).find()||OPEN.matcher(plain).find()||HALF.matcher(clause).find())return false;
        // 识别器常给半句话补上标点。短应答、连词结尾、很短的问句交由复核人判断。
        if(plain.codePoints().noneMatch(c->Character.UnicodeScript.of(c)==Character.UnicodeScript.HAN))
            return length>=1200&&plain.length()>=9;
        boolean question=text.endsWith("？")||text.endsWith("?");
        if(!question&&QUOTE.matcher(text).find())return false;
        if(question&&score>=.9&&plain.length()>=5&&QUESTION.matcher(plain).find())return true;
        return length>=1200&&plain.length()>=(question?7:9);
    }
    static boolean questionFragment(String before,String after){
        String pair=Labels.normal(before)+Labels.normal(after);
        return QUESTION.matcher(pair).find()||pair.contains("什么")||pair.contains("为何");
    }
    static String suggest(String plain,int duration,String original){
        if(plain.isBlank()||QUOTE.matcher(original).find())return "";
        var clauses=original.strip().split("[，,。！!、；;…]+");
        for(int i=0;i<Math.min(clauses.length,2);i++){
            if(i>0&&(clauses[0].length()>14||REPORTING.matcher(clauses[0]).find()))break;
            String part=Labels.normal(clauses[i]);
            if(REQUEST.matcher(part).matches()||(!REPORTING.matcher(clauses[i]).find()&&SWITCH.matcher(part).find()))return "STOP";
        }
        if(duration>2200||plain.length()>10||original.contains("？")||original.contains("?"))return "";
        if(SHORT.contains(plain)||AGREEMENT.matcher(plain).matches())return "CONTINUE";
        if(clauses.length>1 && clauses.length<=3){
            for(String token:clauses)if(!AGREEMENT.matcher(Labels.normal(token)).matches())return "";
            return "CONTINUE";
        }
        return "";
    }
}
