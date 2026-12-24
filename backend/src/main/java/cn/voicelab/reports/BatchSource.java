package cn.voicelab.reports;

import cn.voicelab.common.*;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import cn.voicelab.jobs.*;
import cn.voicelab.systems.Targets;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

@Component
public class BatchSource {
    public record Line(String job,String slot) {}
    public record Entry(String id,String sample,String title,String suite,String mode,String fingerprint,int round,
                        String status,String verdict,Boolean hit,Boolean good,List<Integer> waits,Integer stop,
                        int lag,int duration,boolean reused,boolean severe,int reviews,Double listening,Double cost,Map<String,Integer> metrics,
                        String inputKey,ReviewEvidence review){
        public String key(){return fingerprint+"@"+round;}

        Boolean timing(){
            if("V8".equals(verdict) || !status.equals("DONE") || Set.of("REVIEW","NO_OVERLAP").contains(verdict))return null;
            return Set.of("PASS","TIMELY","WRONG").contains(verdict);
        }

        Entry assess(boolean timingOnly){
            if("V8".equals(verdict))return this;
            Boolean score=timingOnly?timing():good;
            if(!timingOnly && Boolean.TRUE.equals(score) && hit==null && !mode.equals("HOLD"))score=null;
            if(Objects.equals(score,good))return this;
            return new Entry(id,sample,title,suite,mode,fingerprint,round,status,verdict,hit,score,waits,stop,
                    lag,duration,reused,severe,reviews,listening,cost,metrics,inputKey,review);
        }
    }
    public record Batch(Line line,String title,String system,String scope,String mode,String rule,String route,
                        long elapsed,double reserve,Map<String,Entry> items) {}
    private final JdbcTemplate db;
    private final Targets targets;
    private final Planner planner;
    public BatchSource(JdbcTemplate db,Targets targets,Planner planner){this.db=db;this.targets=targets;this.planner=planner;}

    public List<Object> choices(){
        var result=new ArrayList<Object>();
        db.query("""
            SELECT id,title,scope,mode,plan->>'$.basis' basis,plan->'$.targets' targets FROM vl_job
            WHERE scope IN ('DEMO','FIXED') AND status NOT IN ('QUEUED','RUNNING','STOPPING') ORDER BY created DESC
            """,rs->{
            var labels=new LinkedHashMap<String,String>();
            int start=rs.getString("basis").isBlank()?65:66;
            for(var id:Json.parse(rs.getString("targets"))){
                var t=targets.get(id.asText());
                labels.put(Character.toString(start++),t.name()+" · "+t.revision());
            }
            result.add(Map.of("id",rs.getString(1),"title",rs.getString(2),"scope",rs.getString(3),"mode",rs.getString(4),"slots",labels));
        });
        db.query("SELECT route,title,payload FROM vl_archive WHERE category='分项报告' ORDER BY recorded DESC",rs->{
            var groups=Json.parse(rs.getString("payload")).path("groups");
            var slots=new LinkedHashMap<String,String>();
            for(var group:groups)group.path("arms").fieldNames().forEachRemaining(k->slots.put(k,k));
            if(!slots.isEmpty())result.add(Map.of("id",rs.getString(1),"title",rs.getString(2),"scope","V8","mode","ARCHIVE","slots",slots));
        });
        db.query("""
            SELECT a.route,a.title,a.payload FROM vl_archive a
            LEFT JOIN vl_archive b ON b.route=CONCAT('benchmark/',SUBSTRING(a.route,7))
            WHERE a.category='批次' AND b.route IS NULL ORDER BY a.recorded DESC
            """,rs->{
            Map<String,String> slots=new LinkedHashMap<>();
            for(var item:Json.parse(rs.getString("payload")).path("results")){
                String name=item.path("engine").asText("");
                if(!name.isBlank())slots.put(name,name);
            }
            if(!slots.isEmpty())result.add(Map.of("id",rs.getString(1),"title",rs.getString(2),"scope","V8","mode","ARCHIVE","slots",slots));
        });
        return result;
    }

    // 题目指纹仍用于跨批配对。样本独立性仅由受测系统实际收到的条件决定。
    static String inputKey(Sample.Spec spec,String mode,String route,String engine){
        String wire="DIRECT".equals(route)?"pcm":
                "PCMA".equals(route)||"pcma".equals(spec.wire())?"pcma":"pcmu";
        String instruction=switch(Objects.toString(engine,"")){
            case "STREAM","CASCADE","FISH"->Objects.toString(spec.instruction(),"");
            default->"";
        };
        int interval=switch(mode){
            case "MULTI"->Math.max(320,spec.afterMs());
            case "BARGE","BACKCHANNEL"->spec.afterMs();
            default->0;
        };
        return Json.digest(List.of(spec.clips(),mode,interval,instruction,wire));
    }

    public Batch load(Line line){
        require(line!=null&&line.job()!=null&&line.slot()!=null,"请选择批次和版本");
        if(line.job().startsWith("benchmark/"))return archive(line);
        if(line.job().startsWith("tasks/"))return oldBatch(line);
        var plan=planner.get(line.job());
        require(Set.of("FIXED","DEMO").contains(plan.scope()),"自然来电不参与固定题对比");
        var info=db.queryForMap("""
            SELECT status,IFNULL(TIMESTAMPDIFF(MICROSECOND,started,ended) DIV 1000,0) elapsed FROM vl_job WHERE id=?
            """,line.job());
        require(!Set.of("QUEUED","RUNNING","STOPPING").contains(info.get("status")),"等待任务结束后再比较");
        var data=new LinkedHashMap<String,Entry>();
        var target=new String[1];
        var reviews=ReviewEvidence.load(db,line);
        db.query("""
            SELECT r.*,s.fingerprint,s.title,s.mode,s.source,s.spec,t.kind engine,v.id quick_id,v.verdict quick_verdict
            FROM vl_run r JOIN vl_sample s ON s.id=r.sample_id LEFT JOIN vl_target t ON t.id=r.target_id
            LEFT JOIN vl_review v ON v.id=(SELECT MAX(id) FROM vl_review WHERE run_id=COALESCE(r.reused_id,r.id))
            WHERE r.job_id=? AND r.slot=? ORDER BY r.ordinal_no
            """,rs->{
            target[0]=rs.getString("target_id");
            var raw=rs.getString("result");
            var obs=raw==null?null:Json.read(raw,Observation.class);
            String prior=rs.getString("reused_id");
            boolean recorded="DONE".equals(rs.getString("status")) && obs!=null;
            String suite=rs.getString("source");
            var spec=Json.read(rs.getString("spec"),Sample.Spec.class);
            if(suite.equals("BENCH"))suite=Json.parse(spec.rule()).path("suite").asText("BENCH");
            String run=prior==null?rs.getString("id"):prior;
            var review=reviews.getOrDefault(run,ReviewEvidence.NONE)
                    .withQuick(rs.getLong("quick_id"),rs.getString("quick_verdict"));
            String verdict=obs==null?"NONE":obs.verdict();
            Boolean good=obs==null||Set.of("REVIEW","NO_OVERLAP").contains(verdict)?null:obs.good();
            var waits=recorded?obs.timings().stream().map(Observation.Timing::waitMs).toList():List.<Integer>of();
            var item=new Entry(run,rs.getString("sample_id"),rs.getString("title"),suite,
                rs.getString("mode"),rs.getString("fingerprint"),rs.getInt("round_no"),rs.getString("status"),verdict,
                obs==null?null:obs.matched(),good,waits,obs==null?null:obs.stopMs(),obs==null?0:obs.lagMs(),
                obs==null?0:obs.durationMs(),prior!=null,review.severe(),review.count(),review.natural(),
                cost(obs),metrics(obs),inputKey(spec,rs.getString("mode"),plan.mode(),rs.getString("engine")),review);
            data.put(item.key(),item);
        },line.job(),line.slot());
        require(!data.isEmpty(),"该任务没有此版本");
        var t=targets.get(target[0]);
        return new Batch(line,plan.title(),t.name()+" · "+t.revision(),plan.scope(),plan.mode(),
                Objects.toString(plan.rules(),"9.0"),Objects.toString(plan.routeHash(),"未知"),
                ((Number)info.get("elapsed")).longValue(),t.config().reserve().doubleValue(),data);
    }

    private static Map<String,Integer> metrics(Observation obs){
        if(obs==null)return Map.of();
        Map<String,IntSummaryStatistics> groups=new TreeMap<>();
        for(var e:obs.events())if(e.type().startsWith("metric.") && e.text().matches("[0-9]{1,8}"))
            groups.computeIfAbsent(e.type().substring(7),s->new IntSummaryStatistics()).accept(Integer.parseInt(e.text()));
        Map<String,Integer> summary=new TreeMap<>();
        groups.forEach((key,values)->summary.put(key,key.equals("heap")?values.getMax():(int)Math.round(values.getAverage())));
        return summary;
    }

    private Double cost(Observation obs){
        if(obs==null)return null;
        return obs.events().stream().filter(e->e.type().equals("usage") && e.text().startsWith("报告增量 $") && e.text().substring(6).matches("[0-9]+([.][0-9]+)?"))
                .map(e->Double.parseDouble(e.text().substring(6))).reduce(Double::sum).orElse(null);
    }

    private Batch oldBatch(Line line){
        var rows=db.queryForList("SELECT payload FROM vl_archive WHERE route=? AND category='批次'",String.class,line.job());
        require(rows.size()==1,"未找到旧版固定批次");
        var doc=Json.parse(rows.get(0));
        var items=new LinkedHashMap<String,Entry>();
        for(var result:doc.path("results")){
            if(!line.slot().equals(result.path("engine").asText()))continue;
            String id=result.path("id").asText();
            var lookup=db.queryForList("SELECT payload FROM vl_archive WHERE route=? AND category='通话'",String.class,"detail/"+id);
            var recording=Json.parse(lookup.isEmpty()?"{}":lookup.get(0));
            var fp=recording.path("fingerprint").asText("");
            if(fp.isBlank())fp="unmatched-"+line.job()+"-"+items.size();
            var sample=db.queryForList("SELECT id FROM vl_sample WHERE fingerprint=?",String.class,fp).stream().findFirst().orElse("");
            String state=switch(recording.path("status").asText()){
                case "completed" ->"DONE";case "failed" ->"FAILED";default ->"CANCELLED";
            };
            var waits=new ArrayList<Integer>();
            Boolean hit=null;
            if(state.equals("DONE"))for(var t:recording.path("turns")){
                var w=t.path("voice_wait_s");
                waits.add(w.isNumber()?(int)Math.round(w.asDouble()*1000):null);
                hit=t.path("content_match").isBoolean()?t.path("content_match").asBoolean():null;
            }
            var e=new Entry(lookup.isEmpty()?"":id,sample,recording.path("title").asText("旧版记录"),"V8",
                recording.path("mode").asText(),fp,result.path("round").asInt(1),state,"V8",hit,null,
                waits,null,0,(int)(recording.path("duration").asDouble()*1000),false,false,0,null,null,Map.of(),fp,ReviewEvidence.NONE);
            require(items.put(e.key(),e)==null,"该旧批次存在重复的输入与轮次，不能直接比较");
        }
        require(!items.isEmpty(),"未找到可比较的批次版本");
        return new Batch(line,doc.path("name").asText(),line.slot(),"V8","ARCHIVE","V8 批次","V8",0,0,items);
    }

    private Batch archive(Line line){
        var rows=db.queryForList("SELECT payload FROM vl_archive WHERE route=? AND category='分项报告'",String.class,line.job());
        require(!rows.isEmpty(),"未找到已登记的旧报告");
        var d=Json.parse(rows.get(0));
        var data=new LinkedHashMap<String,Entry>();
        for(var g:d.path("groups")){
            var arm=g.path("arms").path(line.slot());
            if(arm.isMissingNode())continue;
            String fp=g.path("fingerprint").asText("");
            if(fp.isBlank())fp="unknown-"+line.job()+"-"+data.size();
            var waits=new ArrayList<Integer>();
            if(arm.path("status").asText().equals("completed"))for(var w:arm.path("waits"))
                waits.add(w.isNumber()?(int)Math.round(1000*w.asDouble()):null);
            Boolean hit=arm.path("match").isBoolean()?arm.path("match").asBoolean():null;
            String state=switch(arm.path("status").asText()){case "completed"->"DONE";case "failed"->"FAILED";default->"CANCELLED";};
            String sample=db.queryForList("SELECT id FROM vl_sample WHERE fingerprint=?",String.class,fp).stream().findFirst().orElse("");
            var item=new Entry(arm.path("id").asText(""),sample,g.path("title").asText(),g.path("suite").asText(),
                g.path("mode").asText().toUpperCase(Locale.ROOT),fp,g.path("round").asInt(1),state,"V8",hit,
                null,waits,null,0,0,false,false,0,null,null,Map.of(),fp,ReviewEvidence.NONE);
            data.put(item.key(),item);
        }
        require(!data.isEmpty(),"该历史报告没有所选架构");
        return new Batch(line,d.path("name").asText(),line.slot(),"V8","ARCHIVE",
                d.path("capture_version").asText("V8"),"V8",0,0,data);
    }
}
