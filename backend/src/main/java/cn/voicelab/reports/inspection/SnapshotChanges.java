package cn.voicelab.reports.inspection;

import cn.voicelab.common.Json;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.Set;

/** 差异单独列示，绝不把当前字段写回旧证据。 */
final class SnapshotChanges {
    private SnapshotChanges(){}
    private static void field(JsonNode a,JsonNode b,String key,String label,Set<String> changes){
        if(!a.path(key).equals(b.path(key)))
            changes.add(label+"　"+a.path(key).asText("未知")+" → "+b.path(key).asText("未知"));
    }
    private static void revisions(JsonNode a,JsonNode b,String row,Set<String> changes){
        var old=a.path("proof").path("turns");var now=b.path("proof").path("turns");
        if(old.size()!=now.size())changes.add(row+"的可复核话轮 "+old.size()+" → "+now.size());
        for(int i=0;i<Math.min(old.size(),now.size());i++){
            var before=old.get(i);var after=now.get(i);
            if(before.equals(after))continue;
            String label=row+"第 "+after.path("turn").asInt()+" 轮";
            field(before,after,"rubric",label+"要点修订",changes);
            field(before,after,"lastReview",label+"人工意见修订",changes);
            field(before,after,"judge",label+"复核器版本",changes);
            field(before,after,"localTask",label+"实播定位",changes);
        }
    }
    static void compare(JsonNode saved,Verification.Side side,String label,Set<String> changes){
        if(side==null)return;
        JsonNode now=Json.parse(Json.write(side));
        field(saved,now,"rules",label+"判据",changes);
        field(saved,now,"path",label+"线路",changes);
        field(saved,now,"plan",label+"计划",changes);
        field(saved,now,"status",label+"任务状态",changes);
        field(saved,now,"targetCount",label+"计划版本数",changes);
        var old=saved.path("calls");var entries=now.path("calls");
        if(old.size()!=entries.size())changes.add(label+"的题次数变化");
        for(int i=0;i<Math.min(old.size(),entries.size());i++){
            var a=old.get(i);var b=entries.get(i);
            if(a.equals(b))continue;
            String row=label+"第 "+(i+1)+" 题";
            for(String k:new String[]{"a","candidate"}){
                var start=a.path("pair").path(k);var end=b.path("pair").path(k);
                if(start.equals(end))continue;
                String column="a".equals(k)?" A":"候选";
                field(start,end,"version",label+column+"目标版本",changes);
                field(start,end,"target",label+column+"目标标识",changes);
                field(start,end,"run",row+column+"投递",changes);
                field(start,end,"listening",row+column+"原报告听评修订",changes);
            }
            revisions(a,b,row,changes);
            if(!a.path("proof").equals(b.path("proof")))changes.add(row+"的录音、逐轮证据或处理记录变化");
            else if(!a.path("pair").equals(b.path("pair")))changes.add(row+"的原报告证据变化");
            else changes.add(row+"的用例或投递变化");
        }
    }
}
