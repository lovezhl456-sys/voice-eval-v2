package cn.voicelab.labeling;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 计算器只能提交候选信号，不能决定人工状态、权限或用例内容。
final class LabelPrediction {
    record Meta(int total,String fingerprint,List<List<Integer>> peer,String algorithm,int speechMs,int pauseMs,String revision) {
        Meta(int total,String fingerprint,List<List<Integer>> peer,String algorithm,int speechMs,int pauseMs){
            this(total,fingerprint,peer,algorithm,speechMs,pauseMs,Json.digest("energy-v1"));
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
    record Part(int start,int end,String text,List<Labels.Word> words,String alignment,Double score,List<Pause> pauses){}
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
        int cursor=a;
        for(var gap:part.pauses()){
            require(gap.start()>=cursor&&gap.start()<=b&&gap.start()<gap.end()&&gap.end()<=duration,"停顿位置无效");
            cursor=gap.end();
            if(classify(gap.score()).equals("complete"))risks.add("停顿后有续声，核对是否接话");
        }
        String tail=classify(part.score()),intent="turn",plain=Labels.normal(part.text());
        boolean ack=b-a<=1350 && Set.of("嗯","好","嗯嗯","啊","是","哦","好的","对","yeah","ok","ya","iya","はい").contains(plain);
        if(plain.isBlank()){risks.add("未取得转写");intent="unknown";}
        else if(ack){
            if(active){intent="backchannel";tail="none";}
            risks.add("短应声可能是独立回答");
        }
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
        if(part.score()!=null)item.put("endScore",part.score());
        item.set("risks",Json.MAPPER.valueToTree(risks));
        item.set("pauses",Json.MAPPER.valueToTree(part.pauses()));
        return item;
    }
}
