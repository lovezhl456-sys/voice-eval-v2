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

        public boolean needsReview(){return review.pending()||review.flagged()||review.rejected()||review.severe();}
        Boolean timing(){
            if(metrics.containsKey("transcriptOnly") || "V8".equals(verdict) || !status.equals("DONE") || Set.of("REVIEW","NO_OVERLAP").contains(verdict))return null;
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
                        long elapsed,double reserve,Map<String,Entry> items,Line basis,Map<String,DecisionScope.Origin> origins) {
        public Batch(Line line,String title,String system,String scope,String mode,String rule,String route,
                     long elapsed,double reserve,Map<String,Entry> items,Line basis){
            this(line,title,system,scope,mode,rule,route,elapsed,reserve,items,basis,Map.of());
        }
        public Batch(Line line,String title,String system,String scope,String mode,String rule,String route,
                     long elapsed,double reserve,Map<String,Entry> items){
            this(line,title,system,scope,mode,rule,route,elapsed,reserve,items,null);
        }
    }
    private final JdbcTemplate db;
    private final Targets targets;
    private final Planner planner;
    public BatchSource(JdbcTemplate db,Targets targets,Planner planner){this.db=db;this.targets=targets;this.planner=planner;}

    private volatile List<Object> legacyChoices;

    public List<Object> choices(boolean includeArchive){
        var result=new ArrayList<Object>();
        var versions=new HashMap<String,String>();
        db.query("SELECT id,name,revision FROM vl_target",r->{
            versions.put(r.getString(1),r.getString(2)+" · "+r.getString(3));
        });
        db.query("""
            SELECT id,title,scope,mode,plan->>'$.basis' basis,plan->>'$.basisSlot' basis_slot,status,
              plan->'$.targets' targets,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created FROM vl_job
            WHERE scope IN ('DEMO','FIXED') AND status NOT IN ('QUEUED','RUNNING','STOPPING','PAUSED','PAUSING')
            ORDER BY vl_job.created DESC,vl_job.id DESC
            """,rs->{
            var labels=new LinkedHashMap<String,String>();
            String basis=Objects.toString(rs.getString("basis"),"");
            int start=basis.isBlank()?65:66;
            for(var item:Json.parse(rs.getString("targets"))){
                String version=versions.computeIfAbsent(item.asText(),key->{
                    var t=targets.get(key);return t.name()+" · "+t.revision();
                });
                labels.put(Character.toString(start++),version);
            }
            result.add(Map.of("id",rs.getString(1),"title",rs.getString(2),"scope",rs.getString(3),
                    "mode",rs.getString(4),"slots",labels,"basis",basis,"created",rs.getString("created"),
                    "basisSlot",Objects.toString(rs.getString("basis_slot"),""),"status",rs.getString("status")));
        });
        if(!includeArchive)return result;
        // 旧版归档在启动导入后只读，只缓存条目标题与版本名，不保留音轨或报告正文。
        if(legacyChoices==null)legacyChoices=ArchivedBatches.choices(db);
        result.addAll(legacyChoices);
        return result;
    }

    // 题目指纹仍用于跨批配对。样本独立性仅由受测系统实际收到的条件决定。
    static String inputKey(Sample.Spec spec,String mode,String route,String engine){
        return cn.voicelab.library.InputIdentity.key(spec,mode,route,engine);
    }

    List<Batch> loadAll(List<Line> lines){
        var archive=new ArchivedBatches(db);
        return lines.stream().map(line->{
            require(line!=null&&line.job()!=null&&line.slot()!=null,"请选择批次和版本");
            if(line.job().startsWith("benchmark/"))return archive.archive(line);
            if(line.job().startsWith("tasks/"))return archive.oldBatch(line);
            return load(line);
        }).toList();
    }

    private Batch load(Line line){
        var plan=planner.get(line.job());
        require(Set.of("FIXED","DEMO").contains(plan.scope()),"自然来电不参与固定题对比");
        var info=db.queryForMap("""
            SELECT status,IFNULL(TIMESTAMPDIFF(MICROSECOND,started,ended) DIV 1000,0) elapsed FROM vl_job WHERE id=?
            """,line.job());
        require(!Set.of("QUEUED","RUNNING","STOPPING","PAUSED","PAUSING").contains(info.get("status")),"等待任务结束后再比较");
        var data=new LinkedHashMap<String,Entry>();
        var target=new String[1];
        var reviews=ReviewEvidence.load(db,line);
        Map<String,DecisionScope.Origin> origins=new HashMap<>();
        db.query("""
            SELECT r.*,s.fingerprint,s.title,s.mode,s.source,s.spec,s.original_no,t.kind engine,v.id quick_id,v.verdict quick_verdict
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
                cost(obs),metrics(obs,rs.getString("source"),spec,recorded),inputKey(spec,rs.getString("mode"),plan.mode(),rs.getString("engine")),review);
            data.put(item.key(),item);
            origins.put(item.key(),DecisionScope.origin((Integer)rs.getObject("original_no"),rs.getString("mixed")!=null,
                    spec,item.mode(),item.metrics().containsKey("transcriptOnly")));
        },line.job(),line.slot());
        require(!data.isEmpty(),"该任务没有此版本");
        var t=targets.get(target[0]);
        return new Batch(line,plan.title(),t.name()+" · "+t.revision(),plan.scope(),plan.mode(),
                Objects.toString(plan.rules(),"9.0"),Objects.toString(plan.routeHash(),"未知"),
                ((Number)info.get("elapsed")).longValue(),t.config().reserve().doubleValue(),data,
                plan.basis().isBlank()?null:new Line(plan.basis(),plan.basisSlot()),origins);
    }

    private static Map<String,Integer> metrics(Observation obs,String source,Sample.Spec spec,boolean recorded){
        Map<String,IntSummaryStatistics> groups=new TreeMap<>();
        if(obs!=null)for(var e:obs.events())if(e.type().startsWith("metric.") && e.text().matches("[0-9]{1,8}"))
            groups.computeIfAbsent(e.type().substring(7),s->new IntSummaryStatistics()).accept(Integer.parseInt(e.text()));
        Map<String,Integer> summary=new TreeMap<>();
        groups.forEach((key,values)->summary.put(key,key.equals("heap")?values.getMax():(int)Math.round(values.getAverage())));
        RecognitionMetrics.record(summary,source,spec,obs,recorded);
        return summary;
    }

    public static Double observedCost(String result){
        return cost(Json.read(result,Observation.class));
    }
    private static Double cost(Observation obs){
        if(obs==null)return null;
        return obs.events().stream().filter(e->e.type().equals("usage") && e.text().startsWith("报告增量 $") && e.text().substring(6).matches("[0-9]+([.][0-9]+)?"))
                .map(e->Double.parseDouble(e.text().substring(6))).reduce(Double::sum).orElse(null);
    }
}
