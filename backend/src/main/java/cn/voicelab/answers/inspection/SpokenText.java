package cn.voicelab.answers.inspection;

import cn.voicelab.answers.Signal;
import cn.voicelab.audio.LocalSpeech;
import cn.voicelab.common.Json;
import java.text.Normalizer;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.regex.Pattern;
import static cn.voicelab.common.Problem.require;

/** 所有时间来自本机声学对齐。建议只能在实收轨中选择，不能用回答文本推算词速。 */
final class SpokenText {
    record Word(String word,int start,int end){}
    record Result(String revision,String text,List<Word> words){}
    record Track(String text,List<Word> words){}
    record Point(Integer ms,String quote){}
    record Cue(Point useful,Point key){}
    private static final Pattern FILL=Pattern.compile("^(?:嗯|哦|啊|呃|好的|好吧|您好|你好|没问题|明白了?|收到|当然可以|请稍等(?:一下)?|稍等(?:一[会下])?|让我(?:来)?(?:想|查|算)(?:一想|一下|一算)?|我(?:来|先|帮您|帮你|给你|给您)(?:查|看|算|想)(?:一想|一下|一算)?|这个问题|根据您(?:刚才)?说的|答案是|首先是|一共(?:是|有)?|总共(?:是|有)?|合计(?:是)?|结果是)++");
    private static final Pattern ONLY=Pattern.compile("^(?:好[的呀]?|可以[的啊]?|明白|嗯+|没问题|知道了|是的|让我想想|正在.{0,8}|我想一下|我查一下|我知道了|我来帮你看看|稍等.*)$");
    private static final Pattern CUE=Pattern.compile(
            "(?:主要是因为|原因(?:在于|就是|是)|具体(?:是|做法是)|建议(?:你|您)?(?:可以)?|推荐(?:你|您)?|首选|比如(?:说)?|例如|第一(?:步|条|项|点|个)?(?:是)?|方法是|最好(?:先)?|可以先|直接(?:用|选)|算出来是)");
    private static final Pattern DIRECT=Pattern.compile(
            "^(?:不能|可以|不可以|不用|没有|无法|没法|我(?:无法|不能|没有|没法)|请问|你是指|您是指|你说的是|您说的是|取决于|有可能|不太适合|适合|不适合|先把|需要先|因为|要先)");
    private static final Pattern VALUE=Pattern.compile("[零一二两三四五六七八九十百千万亿点0-9]+(?:个|本|张|件|元|块|人|位|份|次|天|周|年|小时|分钟|公里|号|点|岁|月|日|米|秒|折)?");
    private static String norm(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]","");
    }
    static Track read(LocalSpeech socket,String version,short[] data,int start,int end,BooleanSupplier stop){
        if(end<=start)return new Track("",List.of());
        var sound=Signal.of(Arrays.copyOfRange(data,start*16,end*16));
        if(sound.firstMs()==null)return new Track("",List.of());
        int a=Math.max(start,start+sound.firstMs()-380),b=Math.min(end,start+sound.lastMs()+400);
        require(b-a<=120000,"单轮语音超过两分钟，请直接复听");
        var req=Map.of("op","spoken","revision",version,"group",Json.digest(List.of("insight",version)),
                "lang","auto","more",true);
        var res=socket.exchange(req,Arrays.copyOfRange(data,a*16,b*16),new short[0],stop,in->in.next(Result.class));
        require(version.equals(res.revision())&&res.text()!=null&&res.text().length()<=4000&&res.words()!=null&&res.words().size()<=3000,
                "声学定位版本或长度不符");
        int last=0;
        var words=new ArrayList<Word>();
        for(var w:res.words()){
            require(w!=null&&w.start()>=last&&w.end()>w.start()&&w.end()<=b-a&&w.word()!=null&&!w.word().isBlank()&&w.word().length()<100,
                    "词时间超出实播区间");
            last=w.end();
            words.add(new Word(w.word(),a+w.start(),a+w.end()));
        }
        return new Track(res.text(),List.copyOf(words));
    }
    static Integer audibleAt(short[] samples,int at,int left,int stop){
        int a=Math.max(left,at-80),b=Math.min(stop,at+200);
        if(a>=b)return null;
        var signal=Signal.of(Arrays.copyOfRange(samples,a*16,b*16));
        if(signal.firstMs()==null||a+signal.firstMs()>at+140||a+signal.lastMs()<at-40)return null;
        return Math.max(at,a+signal.firstMs());
    }
    static Point locate(Track answer,String quote,SpokenTrack.Slice slice,short[] samples){
        if(!slice.needsAnswer()||slice.endMs()==null||slice.voiceMs()==null||slice.uncertain()
                ||quote==null||quote.isBlank()||quote.length()>40||!answer.text().contains(quote))return null;
        String text=norm(answer.text()),target=norm(quote);
        if(target.isBlank()||ONLY.matcher(target).matches())return null;
        int pos=text.indexOf(target);
        if(pos<0||pos!=text.lastIndexOf(target))return null;
        StringBuilder body=new StringBuilder();
        var times=new ArrayList<Integer>();
        for(var w:answer.words()){
            String chars=norm(w.word());
            body.append(chars);
            for(int i=0;i<chars.length();i++)times.add(w.start());
        }
        int match=body.indexOf(target);
        if(match<0||match!=body.lastIndexOf(target))return null;
        int at=times.get(match),floor=Math.max(slice.endMs(),slice.voiceMs());
        if(at<floor-140||at>=slice.stop())return null;
        Integer heard=audibleAt(samples,Math.max(at,floor),floor,slice.stop());
        return heard==null?null:new Point(heard,quote);
    }
    // 只做本机候选。数字应有语境或单位；听点不会成为自动评分。
    static Cue suggest(Track customer,Track assistant,SpokenTrack.Slice slice,short[] samples){
        String text=norm(assistant.text()),q=norm(customer.text());
        if(q.isEmpty()||text.isEmpty()||text.equals(q)||!slice.needsAnswer())return new Cue(null,null);
        int i=0;
        var lead=FILL.matcher(text);if(lead.find())i=lead.end();
        if(i>=text.length()||ONLY.matcher(text.substring(i)).matches())return new Cue(null,null);
        int common=0;
        while(i+common<text.length()&&common<q.length()&&text.charAt(i+common)==q.charAt(common))common++;
        if(common>=3)i+=common;
        var num=VALUE.matcher(text).region(i,text.length());
        Point key=null;
        while(num.find()){
            if(q.contains(num.group())||num.group().length()<2||num.group().matches("点|一[共个下点]?|第一|一个|一[点个]点"))continue;
            String before=text.substring(Math.max(i,num.start()-6),num.start());
            if(num.start()!=i&&!before.matches(".*(?:总共|一共|共有|总计|总数|总价|答案|等于|结果|合计|还剩|共|应该|需要|为|是|有|选项)$"))continue;
            key=locate(assistant,num.group(),slice,samples);
            if(key!=null)break;
        }
        if(key!=null&&q.matches(".*(?:多少|几[个人次岁件天点本张份]|等于|总共|一共|总计|合计).*"))return new Cue(key,key);
        if(i>=text.length())return new Cue(null,null);
        // 找不到明确的结论、做法或澄清时不默认把句首当作有效信息。
        int at=i;
        if(!DIRECT.matcher(text.substring(i)).find()){
            var signal=CUE.matcher(text).region(i,text.length());
            if(!signal.find()||signal.end()>=text.length())return new Cue(key,key);
            at=signal.end();
            if(text.charAt(at)=='的'||text.charAt(at)=='了')return new Cue(null,null);
        }
        var generic=Pattern.compile("^(?:(?:可以|你可以|您可以|建议|推荐|我给你推荐|我给您推荐)?(?:试试|从|考虑|选择)?(?:这|以下)?几(?:个|步|点|种|项|条|方面|方面入手)|可以(?:给你|给您)?推荐(?:你|您)?(?:试试)?|(?:首先|第一)(?:步|点|个|条)?(?:是)?)").matcher(text).region(at,text.length());
        if(generic.find())at=generic.end();
        if(at>=text.length())return new Cue(null,null);
        String part=text.substring(at,Math.min(text.length(),at+6));
        if(q.contains(part)&&part.length()>=3)return new Cue(null,null);
        Point first=locate(assistant,part,slice,samples);
        if(first!=null&&key!=null&&key.ms()<first.ms())first=key;
        return new Cue(first,key);
    }
}
