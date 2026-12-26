package cn.voicelab.labeling;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import static cn.voicelab.common.Problem.require;

// 人工确认按用途分别保留。状态用于标记最近一次操作，不能用它推断另一用途已获准。
final class ReviewScope {
    static boolean has(JsonNode item,String use){
        if(item==null||item.path("machine").asBoolean())return false;
        if(item.has("reviews"))return item.path("reviews").path(use).asBoolean(false);
        String status=item.path("status").asText();
        return switch(use){
            case "timing" -> Set.of("timing","approved").contains(status)&&!item.path("action").asText("").isEmpty();
            case "text" -> Set.of("transcribed","approved").contains(status)&&!item.path("text").asText("").isBlank();
            case "complete" -> status.equals("approved");
            default -> false;
        };
    }
    static void record(ObjectNode v,JsonNode old){
        String state=v.path("status").asText();
        boolean active=Set.of("timing","transcribed","approved").contains(state);
        boolean same=active&&old!=null&&equal(old,v,"startMs","endMs");
        boolean timing=state.equals("timing")||state.equals("approved")&&v.has("action")
                ||same&&has(old,"timing")&&equal(old,v,"intent","tail","action","untilMs");
        boolean text=state.equals("transcribed")||state.equals("approved")&&!v.path("text").asText().isBlank()
                ||same&&has(old,"text")&&equal(old,v,"text");
        boolean complete=state.equals("approved")||same&&has(old,"complete")&&equal(old,v,"intent","tail","words","text");
        v.putObject("reviews").put("timing",timing).put("text",text).put("complete",complete);
        // 保存另一用途时，保留原确认来源。旧版没有区分 AI 与人工，无法仅据 origin 推断。
        var sources=v.putObject("reviewSources");
        for(String use:List.of("timing","text","complete")){
            if(!v.path("reviews").path(use).asBoolean())continue;
            boolean changed="approved".equals(state)||("timing".equals(state)?"timing":"text").equals(use);
            sources.put(use,changed?v.path("reviewBy").asText("unspecified"):
                    old.path("reviewSources").path(use).asText("unspecified"));
        }
    }
    private static boolean equal(JsonNode a,JsonNode b,String... fields){
        for(String field:fields)if(!a.path(field).equals(b.path(field)))return false;
        return true;
    }
    static void clearForUse(JdbcTemplate db,String id,int version,int index,String subject){
        require(db.queryForObject("""
          SELECT COUNT(*) FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
          WHERE i.annotation_id=? AND i.version=? AND (i.position_no=? OR i.position_no=-1)
          AND r.kind='MANUAL' AND (r.subject IN ('GAP','BOUNDARY') OR ?='TRAIN' OR r.subject=?)
          AND (i.state NOT IN ('AGREED','DECIDED') OR i.matches_reference=0)
          """,Integer.class,id,version,index,subject,subject)==0,"当前版本仍有未结盲审、争议或修订意见，请先核对并保存人工版本");
    }
    static void profile(ObjectNode doc,String quality,String scene,String speaker){
        if(quality==null||quality.isBlank()||quality.equals("unknown")){
            require(speaker==null||speaker.isBlank(),"登记同源代号时请同时选择录音条件并填写场景");
            return;
        }
        require(Set.of("clear","phone","noisy","overlap").contains(quality),"请选择实际录音条件");
        doc.put("quality",quality).put("scene",Problem.label(scene,60,"场景").toLowerCase(Locale.ROOT));
        String group=Objects.toString(speaker,"").strip().toLowerCase(Locale.ROOT);
        require(group.isEmpty()||!Labels.normal(group).isEmpty(),"同源代号请包含字母、汉字或数字");
        doc.put("speaker",group.isBlank()?"":Problem.label(group,60,"同源代号"));
    }
}
