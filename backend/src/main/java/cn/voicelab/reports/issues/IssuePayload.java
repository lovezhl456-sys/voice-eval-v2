package cn.voicelab.reports.issues;

import java.util.*;
import static cn.voicelab.reports.issues.IssueEvidence.*;

/** 只在工作台请求时按本次响应去重。实际输入只给局部序号，不把可跨请求关联的摘要发给页面。 */
final class IssuePayload {
    private IssuePayload(){}
    record Profile(String job,String title,String jobState,String at,String slot,String version,Scope scope,String basis){}
    record Question(String sample,String question,Integer originalNo){}
    record Entry(String id,int profile,int topic,int round,int input,String status,String verdict,Boolean matched,
                 int duration,int turns,Integer cue,List<String> symptoms,String reference){}

    static void put(Map<String,Object> out,List<Run> rows){
        var profiles=new LinkedHashMap<Profile,Integer>();
        var topics=new LinkedHashMap<Question,Integer>();
        var inputs=new HashMap<String,Integer>();
        var entries=new ArrayList<Entry>(rows.size());
        for(var r:rows){
            var p=new Profile(r.job(),r.title(),r.jobState(),r.at(),r.slot(),r.version(),r.scope(),r.basis());
            var q=new Question(r.sample(),r.question(),r.originalNo());
            entries.add(new Entry(r.id(),profiles.computeIfAbsent(p,k->profiles.size()),
                topics.computeIfAbsent(q,k->topics.size()),r.round(),inputs.computeIfAbsent(r.input(),k->inputs.size()),
                r.status(),r.verdict(),r.matched(),r.duration(),r.turns(),r.cue(),r.symptoms(),r.reference()));
        }
        out.put("profiles",List.copyOf(profiles.keySet()));
        out.put("topics",List.copyOf(topics.keySet()));
        out.put("runs",entries);
    }
}
