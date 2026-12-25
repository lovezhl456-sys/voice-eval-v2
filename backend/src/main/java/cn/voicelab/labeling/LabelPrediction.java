package cn.voicelab.labeling;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 计算器只能提交候选信号，不能决定人工状态、权限或用例内容。
final class LabelPrediction {
    // 本机预标除权重和分段外，还要核对动作提示、边界风险等处理版本。升级不复用旧规则下的授权。
    private static final String POSTPROCESS="review-hints-6";
    record Meta(int total,String fingerprint,List<List<Integer>> peer,String algorithm,int speechMs,int pauseMs,String revision) {
        Meta(int total,String fingerprint,List<List<Integer>> peer,String algorithm,int speechMs,int pauseMs){
            this(total,fingerprint,peer,algorithm,speechMs,pauseMs,Json.digest("energy-v1"));
        }
        Meta processed(String engine){
            if(!"local".equals(engine))return this;
            return new Meta(total,Json.digest(List.of(POSTPROCESS,fingerprint)),peer,algorithm,speechMs,pauseMs,
                    revision==null?null:Json.digest(List.of(POSTPROCESS,revision)));
        }
        void validate(int duration) {
            require(total>=0&&total<=5000&&fingerprint!=null&&fingerprint.matches("[0-9a-f]{64}"),
                    "预标结果过多或模型信息不完整，请缩短录音");
            require(revision==null||revision.matches("[0-9a-f]{64}"),"预标引擎版本无效");
            Problem.label(algorithm,100,"预标方式");
            require(peer!=null && peer.size()<=10000,"对侧区间异常");
            int last=0;
            for(var span:peer){
                require(span.size()==2&&last<=span.get(0)&&span.get(0)<span.get(1)&&span.get(1)<=duration,"对侧时间异常");
                last=span.get(1);
            }
        }
    }
    record Pause(int start,int end,Double score){}
    record Part(int start,int end,String text,List<Labels.Word> words,String alignment,Double score,List<Pause> pauses,
                Integer textFrom,Integer lead,boolean recovered,String secondary){
        Part(int start,int end,String text,List<Labels.Word> words,String alignment,Double score,List<Pause> pauses){
            this(start,end,text,words,alignment,score,pauses,null,null,false,null);
        }
        Part(int start,int end,String text,List<Labels.Word> words,String alignment,Double score,List<Pause> pauses,Integer from,Integer lead){
            this(start,end,text,words,alignment,score,pauses,from,lead,false,null);
        }
    }
    static String classify(Double score) {
        if(score==null)return "unknown";
        require(Double.isFinite(score)&&score>=0&&score<=1,"句尾分数超出范围");
        return score>=.76?"complete":score<=.24?"hold":"unknown";
    }
    static ObjectNode draft(Part part,Meta meta,int duration,String task,int index,boolean paired) {
        int a=part.start(),b=part.end();
        require(a>=0 && b>a && b<=duration && part.text()!=null && part.words()!=null && part.pauses()!=null &&
                part.pauses().size()<=300&&Set.of("none","anchor","ctc","failed").contains(part.alignment()),"预标片段不完整");
        int overlap=0;boolean active=false;
        for(var peer:meta.peer()){
            overlap+=Math.max(0,Math.min(peer.get(1),b)-Math.max(peer.get(0),a));
            active|=peer.get(0)<=a&&a<peer.get(1);
        }
        var risks=new LinkedHashSet<String>();
        int from=part.textFrom()==null?a:part.textFrom();
        require(from>=0 && from<=a && a-from<=2000 && (part.lead()==null||part.lead()>=from&&part.lead()<a),
                "转写窗口与原片段不符");
        if(part.lead()!=null)risks.add("片段之前可能有漏字");
        int cursor=a;
        for(var gap:part.pauses()){
            require(gap.start()>=cursor&&gap.start()<=b&&gap.start()<gap.end()&&gap.end()<=duration,"停顿位置无效");
            cursor=gap.end();
            if(classify(gap.score()).equals("complete"))risks.add("停顿后有续声，核对是否接话");
        }
        String tail=classify(part.score()),intent="turn",plain=Labels.normal(part.text());
        String cue=part.recovered()?"":TurnCue.suggest(plain,b-a,part.text());
        if(part.recovered()){
            require(meta.total()==1&&a==0&&b==duration&&duration>=180&&duration<=3000&&part.score()==null&&part.pauses().isEmpty(),
                    "短录音补检区间无效");
            require("anchor".equals(part.alignment())&&part.words().size()>=(duration<=1800?1:2)
                    &&part.secondary()!=null&&!Labels.normal(part.secondary()).isEmpty(),"补检缺少字词定位，请复听原声");
            intent="unknown";
            risks.add("短录音补检，仅供复听，请确认是否有人声");
        }
        if(plain.isBlank()){risks.add("未取得转写");intent="unknown";}
        else if(cue.equals("CONTINUE")){
            if(active){intent="backchannel";tail="none";}
            risks.add(active?"在播时出现短应声，核对是否续播":"疑似附和，也可能是独立回答");
        }else if(cue.equals("STOP"))risks.add("含暂停或换题表达，核对是否在打断");
        if(b-a<1000)risks.add("不足一秒");
        if(overlap>0)risks.add("双方重叠，核对实际播报");
        if(tail.equals("unknown"))risks.add("句尾待定");
        if(b+40>=duration)risks.add("可能截断");
        if(part.alignment().equals("failed"))risks.add("字词定位未完成");
        if(!plain.isEmpty()&&!plain.equals(Labels.normal(String.join("",part.words().stream().map(Labels.Word::word).toList()))))
            risks.add("部分文字未定位");
        var segment=new Labels.Segment(a,b,part.text(),intent,tail,"","pending",part.words());
        Labels.validate(segment,duration);
        ObjectNode item=Json.MAPPER.valueToTree(segment);
        item.put("uid",task+"-"+index).put("suggestion",task).put("suggestionIndex",index)
            .put("alignment",part.alignment()).put("machine",true).put("origin","machine");
        if(paired)item.put("overlapMs",overlap);
        if(part.recovered())item.put("recovered",true);
        if(part.secondary()!=null){
            require(part.alignment().equals("anchor")&&part.secondary().length()<=2400,"对照转写来源或长度无效");
            String second=Labels.normal(part.secondary());
            if(!second.isBlank()&&!plain.isBlank()&&second.equals(plain))item.put("textCheck","agree");
            else if(!second.isBlank()){
                item.put("textCheck",plain.isBlank()?"single":"different").put("alternative",part.secondary());
                risks.add(plain.isBlank()?"主转写缺失，对齐器另有结果":"两套转写存在分歧，需核对原声");
            }
        }
        if(from<a)item.put("textFromMs",from);
        if(part.lead()!=null)item.put("leadMs",part.lead());
        if(!cue.isEmpty())item.put("cue",cue);
        if(part.score()!=null)item.put("endScore",part.score());
        item.set("risks",Json.MAPPER.valueToTree(risks));
        item.set("pauses",Json.MAPPER.valueToTree(part.pauses()));
        return item;
    }
}
