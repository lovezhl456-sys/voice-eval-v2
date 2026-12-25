package cn.voicelab.labeling;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static cn.voicelab.common.Problem.require;

@Service
public class LabelReview {
    private final Labels labels;
    public LabelReview(Labels labels){this.labels=labels;}
    public record Boundary(int version,int index,String operation,int atMs){}

    static ObjectNode apply(JdbcTemplate db,ObjectNode doc,Labels.Edit req,ObjectNode old){
        Labels.Segment item=req.item();
        ObjectNode value=Json.MAPPER.valueToTree(item);
        String act=Objects.toString(req.action(),"");
        if(!act.isEmpty()||"timing".equals(item.status())){
            require(Set.of("REPLY","WAIT","CONTINUE","STOP").contains(act),"请选择此时助手应做的动作");
            if(act.equals("WAIT")){
                require(req.untilMs()!=null && req.untilMs()>=item.endMs()+20 && req.untilMs()<=doc.path("durationMs").asInt(),
                        "等待终点须在片段结束至少 20 毫秒后且不超过原声");
                value.put("untilMs",req.untilMs());
            }
            value.put("action",act);
        }
        if(item.status().equals("timing")){
            require(!item.intent().equals("unknown")&&!item.tail().equals("unknown"),"请核对发言含义和句尾后确认时序");
        }
        value.put("uid",old==null?UUID.randomUUID().toString():old.path("uid").asText(UUID.randomUUID().toString()));
        String reviewer=Objects.toString(req.reviewBy(),"unspecified");
        require(Set.of("manual","assisted","reference","unspecified").contains(reviewer),"请选择有效的复核来源");
        require(!"approved".equals(item.status())||!Set.of("assisted","reference").contains(reviewer),
                "完整审核需由本人逐项核对。AI 辅助或原集依据可分别记录时序、转写");
        value.put("origin","revision").put("reviewBy",reviewer).put("machine",false);
        if(old!=null){
            for(String key:List.of("suggestion","suggestionIndex","original","prior","risks","pauses","endScore","overlapMs","alignment","legacyEvidence","textFromMs","leadMs","cue","boundsChanged","recovered","textCheck","alternative"))
                if(old.has(key))value.set(key,old.get(key));
            if(!old.has("origin")&&!old.has("legacyEvidence")){
                var evidence=value.putObject("legacyEvidence");
                for(String key:List.of("status","words","text","intent","tail","startMs","endMs"))
                    if(old.has(key))evidence.set(key,old.get(key));
            }
            if(old.path("startMs").asInt()!=item.startMs()||old.path("endMs").asInt()!=item.endMs()){
                value.remove(List.of("overlapMs","endScore","pauses","risks","textFromMs","leadMs","cue","textCheck","alternative"));
                value.put("boundsChanged",true);
            }
            if(!old.path("text").asText().equals(item.text()))value.remove(List.of("risks","cue","textCheck","alternative"));
            if(!old.path("words").equals(value.path("words")))value.remove("alignment");
        }
        if(req.task()!=null&&!req.task().isBlank()){
            require(req.suggestion()!=null&&db.queryForObject("""
                SELECT COUNT(*) FROM vl_label_task t JOIN vl_label_chunk c ON t.id=c.task_id
                WHERE t.id=? AND t.annotation_id=? AND c.position_no=?
                """,Integer.class,req.task(),doc.path("id").asText(),req.suggestion())==1,"该建议不属于当前录音");
            value.put("suggestion",req.task()).put("suggestionIndex",req.suggestion());
        }
        ReviewScope.record(value,old);
        return value;
    }

    // 拆分、合并只产生待复核版本。旧文本和跨界词始终可从原版取回。
    @Transactional
    public Object change(String id,Boundary req){
        ObjectNode doc=labels.get(id,0,true);
        if(req.version()!=doc.path("version").asInt())throw new Problem(409,"标注已有新版本，需重新核对");
        ArrayNode items=(ArrayNode)doc.path("items");
        int at=req.index();
        require(at>=0&&at<items.size(),"请先选择片段");
        JsonNode original=items.get(at);
        if("split".equals(req.operation())){
            int t=req.atMs();
            require(t>original.path("startMs").asInt()&&t<original.path("endMs").asInt(),"请在片段内部选择拆分位置");
            ObjectNode left=piece(original,original.path("startMs").asInt(),t);
            ObjectNode right=piece(original,t,original.path("endMs").asInt());
            left.put("text",original.path("text").asText());right.put("text","");
            if(left.path("words").size()+right.path("words").size()==original.path("words").size()
                    &&!left.path("words").isEmpty()&&!right.path("words").isEmpty()
                    &&Labels.normal(words(left)+words(right)).equals(Labels.normal(original.path("text").asText()))){
                left.put("text",words(left));right.put("text",words(right));
            }
            items.set(at,left);items.insert(at+1,right);
        }else{
            require("merge".equals(req.operation())&&at+1<items.size(),"没有可合并的下一段");
            JsonNode next=items.get(at+1);
            require(original.path("endMs").asInt()<=next.path("startMs").asInt(),"重叠或倒序的片段请先调整边界");
            var merged=piece(original,original.path("startMs").asInt(),next.path("endMs").asInt());
            var text=(original.path("text").asText()+" "+next.path("text").asText()).strip();
            require(text.length()<=4000,"合并后文字过长");
            merged.put("text",text);
            var list=(ArrayNode)merged.path("words");
            next.path("words").forEach(w->{if(valid(w))list.add(w);});
            require(list.size()<=600,"合并后逐词记录过多");
            items.set(at,merged);items.remove(at+1);
        }
        labels.append(doc,req.version()+1);
        return Map.of("version",req.version()+1);
    }
    private static boolean valid(JsonNode w){
        return w.path("start").isInt()&&w.path("end").isInt()&&w.path("start").asInt()<w.path("end").asInt();
    }
    private static String words(JsonNode x){
        var list=new ArrayList<String>();
        x.path("words").forEach(w->list.add(w.path("word").asText()));
        return String.join(" ",list);
    }
    private static ObjectNode piece(JsonNode old,int a,int b){
        var x=Json.MAPPER.createObjectNode().put("uid",UUID.randomUUID().toString())
                .put("startMs",a).put("endMs",b).put("intent","turn").put("tail","unknown")
                .put("status","pending").put("notes","").put("origin","boundary");
        x.putArray("risks").add("边界已变更，核对转写和跨界词");
        var list=x.putArray("words");
        for(var w:old.path("words"))if(valid(w)&&w.path("start").asInt()>=a&&w.path("end").asInt()<=b)list.add(w);
        return x;
    }
}
