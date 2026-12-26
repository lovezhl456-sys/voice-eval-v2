package cn.voicelab.reports.issues;

import cn.voicelab.common.Json;
import java.util.*;

/** 只按题次原记录识别症状和可判范围。验证必须同时核实采集条件、输入身份和时间顺序。 */
final class IssueEvidence {
    private IssueEvidence(){}

    record Scope(String family,String kind,String mode,String route,String rules,String scene) {}
    record Key(String sample,int round,String input) {}
    record Run(String id,String job,String title,String jobState,String at,String slot,String version,
               Scope scope,String sample,String question,Integer originalNo,int round,String input,
               String status,String verdict,Boolean matched,int duration,int turns,Integer cue,
               List<String> symptoms,String reference,String basis){
        boolean fresh(){return reference==null;}
        Key key(){return new Key(sample,round,input);}
        boolean recorded(){return fresh()&&("DONE".equals(status)||"FAILED".equals(status));}
        boolean same(Run prev){
            return scope.equals(prev.scope)&&key().equals(prev.key())&&!scope.route.startsWith("未知")
                    &&!"未知".equals(scope.rules);
        }
        boolean later(Run prior){return !job.equals(prior.job)&&at.compareTo(prior.at)>0;}
        boolean passes(String symptom){
            if(!fresh()||!"DONE".equals(status)||symptoms.contains(symptom))return false;
            if("ERROR".equals(symptom))return !Set.of("ERROR","NONE","REVIEW","NO_OVERLAP").contains(verdict);
            if("MANUAL".equals(symptom)||"REVIEW_NOTE".equals(symptom))
                return duration>0&&Set.of("PASS","TIMELY").contains(verdict);
            if("WRONG".equals(symptom))return "PASS".equals(verdict)&&Boolean.TRUE.equals(matched);
            return "PASS".equals(verdict)||"TIMELY".equals(verdict);
        }
        boolean judged(String symptom){
            if(!recorded())return false;
            if(symptoms.contains(symptom)||passes(symptom))return true;
            if(!"DONE".equals(status)||"WRONG".equals(symptom)&&matched==null)return false;
            return !Set.of("REVIEW","NO_OVERLAP","NONE","ERROR").contains(verdict);
        }
    }

    record Mark(List<String> symptoms,Integer cue) {}
    static Mark symptoms(String status,String verdict,Boolean hit,String events,boolean review){
        Set<String> result=new LinkedHashSet<>();
        if("FAILED".equals(status))result.add("ERROR");
        Integer clear=null;
        if("DONE".equals(status)){
            if(!Set.of("PASS","TIMELY","NONE").contains(verdict))result.add(verdict);
            if(Boolean.FALSE.equals(hit))result.add("WRONG");
            if("SILENT".equals(verdict)&&events!=null){
                for(var e:Json.parse(events)){
                    String name=e.path("type").asText();
                    if(Set.of("play.clear","realtime.gate.withdrawn","realtime.gate.revoked").contains(name))
                        clear=e.path("ms").asInt();
                    else if("output.first".equals(name))clear=null;
                }
                if(clear!=null)result.add("WITHDRAWN");
            }
            if(review)result.add("REVIEW_NOTE");
        }
        return new Mark(List.copyOf(result),clear);
    }
}
