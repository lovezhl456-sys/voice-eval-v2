package cn.voicelab.reports.inspection;

import cn.voicelab.control.TraceLog;
import cn.voicelab.jobs.Plan;
import cn.voicelab.reports.Reports;
import java.util.*;

/** 只在分析页按需输出诊断实际读取的字段。先用完整原报告判分，不裁剪原报告或时间轴的证据。 */
public final class InspectionView {
    private InspectionView(){}
    record Step(String slot,boolean reuse){}
    record Event(int ms,String type){}
    record Point(int seq,Integer turn,Integer generation,String event,String source,String clock,Integer ms,Integer valueMs){
        Point(TraceLog.Point p){this(p.seq(),p.turn(),p.generation(),p.event(),p.source(),p.clock(),p.ms(),p.valueMs());}
    }
    record Result(String verdict,Integer firstMs,Integer stopMs,int durationMs,String answer,String error,
                  List<Event> events,Map<String,List<Point>> trace){}
    record Take(String id,String slot,String target,String status,Result result,String caller,String assistant,String mixed){}
    record Row(String sample,String title,String mode,String fingerprint,int round,Take a,Take b,String change){}

    private static Take compact(Reports.Take t){
        if(t==null)return null;
        var r=t.result();
        var data=r==null?null:new Result(r.verdict(),r.firstMs(),r.stopMs(),r.durationMs(),r.answer(),r.error(),
                r.events()==null?List.of():r.events().stream().map(e->new Event(e.ms(),e.type())).toList(),
                r.trace()==null||r.trace().points()==null?null:Map.of("points",r.trace().points().stream().map(Point::new).toList()));
        return new Take(t.id(),t.slot(),t.target(),t.status(),data,t.caller(),t.assistant(),t.mixed());
    }
    // 补测摘要只需首轮的原判、行为结论与投递身份，复听和事件仍直接进入原始时间轴。
    record FirstTake(String id,String slot,String target,String status,Map<String,String> result){}
    record FirstRow(String sample,String fingerprint,int round,FirstTake a,FirstTake b,String change){}
    private static FirstTake first(Reports.Take t){
        return t==null?null:new FirstTake(t.id(),t.slot(),t.target(),t.status(),
                t.result()==null?null:Collections.singletonMap("verdict",t.result().verdict()));
    }
    public static Map<String,Object> project(Map<String,Object> report,boolean initial){
        var data=new LinkedHashMap<>(report);
        data.keySet().retainAll(Set.of("id","title","mode","scope","status","created","paired","names","scopeAnalysis",
                "candidate","finished","cohort","total"));
        var plan=(Plan)report.get("plan");
        var fields=new LinkedHashMap<String,Object>();
        fields.put("rules",plan.rules());fields.put("routeHash",plan.routeHash());fields.put("signature",plan.signature());
        fields.put("basis",plan.basis());fields.put("basisSlot",plan.basisSlot());fields.put("mode",plan.mode());
        fields.put("samples",plan.samples());fields.put("targets",plan.targets());fields.put("repeats",plan.repeats());
        fields.put("steps",initial||plan.steps()==null?null:plan.steps().stream().map(s->new Step(s.slot(),s.reuse())).toList());
        data.put("plan",fields);
        if(initial){
            var columns=new ArrayList<Map<String,List<Reports.Reading>>>();
            columns.add(Map.of("items",Reports.readings(report,0)));
            if(Boolean.TRUE.equals(report.get("paired")))columns.add(Map.of("items",Reports.readings(report,1)));
            data.put("scopeAnalysis",Map.of("columns",columns));
            var calls=new ArrayList<FirstRow>();
            for(Object item:(List<?>)report.get("rows")){
                var r=(Reports.Row)item;
                calls.add(new FirstRow(r.sample(),r.fingerprint(),r.round(),first(r.a()),first(r.b()),r.change()));
            }
            data.put("rows",calls);
            return data;
        }
        var rows=new ArrayList<Row>();
        for(Object item:(List<?>)report.get("rows")){
            var r=(Reports.Row)item;
            rows.add(new Row(r.sample(),r.title(),r.mode(),r.fingerprint(),r.round(),compact(r.a()),compact(r.b()),r.change()));
        }
        data.put("rows",rows);
        return data;
    }
}
