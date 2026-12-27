package cn.voicelab.labeling.queue;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 区间按源录音的毫秒坐标比较。历史风险只能提示复查，不能代替当前文字判断。 */
public final class ScopeEvidence {
    private ScopeEvidence(){}
    public record Hint(int version,int index,int startMs,int endMs,String region,List<String> reasons,boolean previous){}
    public record Coverage(int inside,int outside,int partial,List<Hint> hints){
        public boolean needsReview(){return hints.stream().anyMatch(h->!h.region().equals("OUTSIDE"));}
    }
    public static String region(int a,int b,int from,int to){
        if(b<=from||a>=to)return "OUTSIDE";
        if(a>=from&&b<=to)return "INSIDE";
        return "PARTIAL";
    }
    public static boolean textConfirmed(JsonNode v){
        if(v.path("machine").asBoolean()||v.path("text").asText("").isBlank())return false;
        return v.has("reviews")?v.path("reviews").path("text").asBoolean():
                Set.of("transcribed","approved").contains(v.path("status").asText());
    }
    private static List<String> textRisks(JsonNode v){
        var result=new ArrayList<String>();
        if(v.hasNonNull("alternative"))result.add("两路转写分歧");
        if(v.hasNonNull("leadMs"))result.add("开头可能漏字");
        return result;
    }
    public static Coverage inspect(JsonNode doc,int version,JsonNode previous,int originalVersion,int from,int to){
        require(from>=0&&to>from&&to<=doc.path("durationMs").asInt(),"请重新核对题目回放范围");
        int inside=0,outside=0,partial=0;
        var flags=new ArrayList<Hint>();
        var represented=new HashSet<Integer>();
        int i=0;
        for(var v:doc.path("items")){
            int start=v.path("startMs").asInt(),end=v.path("endMs").asInt();
            var where=region(start,end,from,to);
            boolean pending=!Set.of("approved","excluded","timing","transcribed").contains(v.path("status").asText());
            if(pending)switch(where){case "INSIDE"->inside++;case "OUTSIDE"->outside++;default->partial++;}
            var reasons=new LinkedHashSet<String>();
            if(!textConfirmed(v)&&!"excluded".equals(v.path("status").asText()))reasons.addAll(textRisks(v));
            if(pending)for(var r:v.path("risks")){
                if(!r.asText().isBlank()&&!(r.asText().contains("两套转写")&&v.hasNonNull("alternative"))
                        &&!(r.asText().contains("漏字")&&v.hasNonNull("leadMs")))reasons.add(r.asText());
            }
            if(!reasons.isEmpty())flags.add(new Hint(version,i,start,end,where,List.copyOf(reasons),false));
            int original=v.path("suggestionIndex").asInt(-1);
            if(original>=0&&doc.path("proposal").equals(v.path("suggestion"))&&
                    (textConfirmed(v)||v.hasNonNull("alternative")||v.hasNonNull("leadMs")))represented.add(original);
            i++;
        }
        if(previous!=null&&originalVersion>0&&originalVersion<version&&doc.path("track").equals(previous.path("track"))){
            int j=-1;
            for(var v:previous.path("items")){
                j++;
                var reasons=textRisks(v);
                if(represented.contains(j)||reasons.isEmpty())continue;
                int start=v.path("startMs").asInt(),end=v.path("endMs").asInt();
                flags.add(new Hint(originalVersion,j,start,end,region(start,end,from,to),reasons,true));
            }
        }
        return new Coverage(inside,outside,partial,flags);
    }
}
