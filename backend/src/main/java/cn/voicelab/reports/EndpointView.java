package cn.voicelab.reports;

import cn.voicelab.evaluation.Observation;
import cn.voicelab.jobs.Plan;
import java.util.*;

/** 判停分析只需要首轮实播时间和门控类型，不返回转写、轨道地址或任务指令。 */
public record EndpointView(String id,String title,String candidate,boolean paired,Map<String,List<String>> plan,
                           Map<String,String> names,List<Row> rows) {
    private static final Set<String> GATES=Set.of("realtime.gate.continued","realtime.gate.revoked","realtime.gate.withdrawn");
    record Gate(String type){}
    record Evidence(String verdict,Integer firstMs,List<Observation.Timing> turns,List<Gate> events){}
    record Call(String id,String target,String status,boolean assistant,Evidence result){}
    record Row(String sample,int round,Call a,Call b){}

    static EndpointView of(String id,String candidate,Plan plan,Map<String,String> names,List<Reports.Row> rows){
        return new EndpointView(id,plan.title(),candidate,plan.targets().size()>=2||!plan.basis().isBlank(),
                Map.of("targets",plan.targets()),names,rows.stream()
                .map(row->new Row(row.sample(),row.round(),call(row.a()),call(row.b()))).toList());
    }
    private static Call call(Reports.Take t){
        if(t==null)return null;
        var obs=t.result();
        Evidence result=obs==null?null:new Evidence(obs.verdict(),obs.firstMs(),
                obs.turns()==null?List.of():obs.turns().stream().limit(1).toList(),
                obs.events()==null?List.of():obs.events().stream().filter(e->GATES.contains(e.type()))
                        .map(e->new Gate(e.type())).distinct().toList());
        return new Call(t.id(),t.target(),t.status(),t.assistant()!=null,result);
    }
}
