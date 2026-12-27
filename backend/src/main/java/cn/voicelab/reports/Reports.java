package cn.voicelab.reports;

import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;

import cn.voicelab.common.*;
import cn.voicelab.jobs.*;
import cn.voicelab.systems.*;
import cn.voicelab.reports.ReportQuery.Key;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import java.util.stream.Stream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Reports {
    public record Review(String verdict,String note) {}
    public record Take(String id,String slot,String target,String status,Observation result,
                       String caller,String assistant,String mixed,Review review){}
    public record Row(String sample,String title,String mode,String fingerprint,Integer originalNo,int round,
                      Take a,Take b,String change) {}
    private final JdbcTemplate db;
    private final Planner planner;
    private final Targets targets;

    private final HoldoutAudit holdouts;
    public Reports(JdbcTemplate db,Planner planner,Targets targets,HoldoutAudit holdouts){
        this.db=db;this.planner=planner;this.targets=targets;this.holdouts=holdouts;
    }

    private Take readTake(ResultSet rs,ReportQuery view) throws SQLException {
        String original=rs.getString("reused_id");
        String verdict=rs.getString("verdict");
        Review review=verdict==null?null:new Review(verdict,rs.getString("note"));
        return new Take(original==null?rs.getString("id"):original,rs.getString("slot"),rs.getString("target_id"),
                rs.getString("status"),view.observation(rs.getString("result")),rs.getString("caller"),
                rs.getString("assistant"),rs.getString("mixed"),review);
    }

    private DecisionScope.Source source(ResultSet rs,Take take,boolean basis,String route) throws SQLException {
        var spec=Json.read(rs.getString("spec"),Sample.Spec.class);
        String mode=rs.getString("mode");
        boolean asr=spec.rule()!=null&&spec.rule().contains("\"labelEvent\"")&&
                "ASR".equals(Json.parse(spec.rule()).path("labelEvent").path("action").asText());
        var origin=DecisionScope.origin((Integer)rs.getObject("original_no"),take.mixed()!=null,spec,mode,asr);
        String input=BatchSource.inputKey(spec,mode,route,rs.getString("engine"));
        return new DecisionScope.Source(input,basis||rs.getString("reused_id")!=null,asr,origin);
    }

    private void attach(Map<Key,Row> rows,String job,String basisSlot,String candidate,ReportQuery view,
                        Map<Take,DecisionScope.Source> sources,String route,Key only){
        boolean basis=!basisSlot.isBlank();
        view.read(db,job,basis?basisSlot:"A",basis?basisSlot:candidate,only,rs->{
            var key=new Key(rs.getString("sample_id"),rs.getInt("round_no"));
            Row old=rows.get(key);
            // 沿用的批次只补齐已选题次的基线，不能把原批次的其他题带入本次统计。
            if(basis&&old==null)return;
            var take=readTake(rs,view);
            if(sources!=null)sources.put(take,source(rs,take,basis,route));
            Take a=old==null?null:old.a();
            Take b=old==null?null:old.b();
            if(basis||take.slot().equals("A"))a=take;
            else b=take;
            rows.put(key,new Row(key.sample(),rs.getString("title"),rs.getString("mode"),
                    rs.getString("fingerprint"),(Integer)rs.getObject("original_no"),key.round(),a,b,change(a,b)));
        });
    }

    static String change(Take a,Take b) {
        if(a==null || b==null || a.result()==null || b.result()==null)return "NONE";
        Observation x=a.result(),y=b.result();
        if(List.of("NO_OVERLAP","REVIEW").contains(x.verdict()) ||
                List.of("NO_OVERLAP","REVIEW").contains(y.verdict()))return "UNKNOWN";
        if((x.matched()==null && y.matched()!=null && x.good()) ||
                (y.matched()==null && x.matched()!=null && y.good()))return "UNKNOWN";
        if(x.good() && !y.good())return "REGRESSED";
        if(!x.good() && y.good())return "FIXED";
        return x.good()?"STABLE":"BOTH";
    }

    private Map<String,Object> summary(List<Take> calls) {
        var valid=calls.stream().filter(t->t!=null && t.result()!=null).map(Take::result).toList();
        Map<String,Object> o=new LinkedHashMap<>();
        o.put("count",valid.size());
        o.put("matched",valid.stream().filter(r->Boolean.TRUE.equals(r.matched())).count());
        o.put("judged",valid.stream().filter(r->r.matched()!=null).count());
        o.put("good",valid.stream().filter(Observation::good).count());
        o.put("failed",valid.stream().filter(r->r.verdict().equals("ERROR")).count());
        o.put("early",valid.stream().filter(r->r.verdict().equals("EARLY")).count());
        return o;
    }

    private static List<Observation.Timing> timings(Take t){
        return t==null || t.result()==null || !"DONE".equals(t.status())?List.of():t.result().timings();
    }
    static Integer p95(List<Integer> input) {
        if(input.isEmpty())return null;
        var xs=input.stream().sorted().toList();
        double i=(xs.size()-1)*.95;
        int lo=(int)i, hi=(int)Math.ceil(i);
        return (int)Math.round(xs.get(lo)+(xs.get(hi)-xs.get(lo))*(i-lo));
    }

    private List<Row> paired(Plan plan,String id,String candidate,ReportQuery view,Map<Take,DecisionScope.Source> sources,Key only){
        require(candidate.matches("[B-E]") && candidate.charAt(0)-65<Math.max(plan.targets().size(),2),"该版本不在计划中");
        var table=new LinkedHashMap<Key,Row>();
        attach(table,id,"",candidate,view,sources,plan.mode(),only);
        if(!plan.basis().isBlank())attach(table,plan.basis(),plan.basisSlot(),candidate,view,sources,plan.mode(),only);
        return new ArrayList<>(table.values());
    }
    private Map<String,String> names(List<Row> rows){
        Map<String,String> names=new LinkedHashMap<>();
        rows.stream().flatMap(r->Stream.of(r.a(),r.b())).filter(Objects::nonNull).map(Take::target)
                .distinct().forEach(key->{var t=targets.get(key);names.put(key,t.name()+" · "+t.revision());});
        return names;
    }

    // 冻结时直接投影报告的逐项判定与独立输入分组，不再用原判或题目数推算行为分母。
    public record Reading(String id,boolean reused,String change,String reason,Integer input){}
    public static List<Reading> readings(Map<String,Object> report,int index){
        var scope=(DecisionScope.Scope)report.get("scopeAnalysis");
        var column=scope.columns().get(index);
        var group=new Integer[column.items().size()];
        int n=0;
        for(var input:column.stability()){
            n++;
            for(var trial:input.trials())for(int row:trial.rows())group[row]=n;
        }
        var out=new ArrayList<Reading>();
        for(var item:column.items())out.add(new Reading(item.id(),item.reused(),item.change(),item.reason(),group[out.size()]));
        return List.copyOf(out);
    }

    // 首页沿用报告的可比性判据，只返回候选列的计数。
    public record Counts(int compared,int regressed,int fixed,int unjudged){}
    public record Brief(String id,String title,String scope,int count,boolean paired,long failed,Counts column){}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Brief brief(String id){
        var plan=planner.get(id);
        Map<Take,DecisionScope.Source> sources=new IdentityHashMap<>();
        var rows=paired(plan,id,"B",ReportQuery.HOME,sources,null);
        boolean two=plan.targets().size()>=2||!plan.basis().isBlank();
        Counts counts=null;
        if(two&&!"LIVE".equals(plan.scope())){
            var b=DecisionScope.report(rows,sources,Map.of(),true).columns().get(1);
            counts=new Counts(b.compared(),b.regressed(),b.fixed(),b.unjudged());
        }
        long failed=rows.stream().map(Row::b).filter(Objects::nonNull).map(Take::result)
                .filter(r->r!=null&&"ERROR".equals(r.verdict())).count();
        return new Brief(id,plan.title(),plan.scope(),rows.size(),two,failed,counts);
    }

    // 同一题次、沿用基线和补跑仍由原配对逻辑解析。没有配对时返回空列表。
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public List<Row> peer(String id,String candidate,String sample,int round){
        require(round>=1&&sample!=null&&!sample.isBlank(),"请选择原题和遍次");
        return paired(planner.get(id),id,candidate,ReportQuery.PEER,null,new Key(sample,round));
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public EndpointView endpoint(String id,String candidate){
        var plan=planner.get(id);
        var rows=paired(plan,id,candidate,ReportQuery.ENDPOINT,null,null);
        return EndpointView.of(id,candidate,plan,names(rows),rows);
    }
    // 回答复核只取已标注的题次，不下载逐帧事件、任务指令和整个执行计划。与原报告共用沿用基线和补跑配对。
    public record AnswerIndex(String id,String title,int variants,Map<String,String> names,List<Row> rows,
                              HoldoutAudit.Summary cohort,boolean reuseA){}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public AnswerIndex answers(String id,String candidate){
        var plan=planner.get(id);
        String status=db.queryForObject("SELECT status FROM vl_job WHERE id=?",String.class,id);
        require("FIXED".equals(plan.scope())&&Set.of("COMPLETED","PARTIAL","INTERRUPTED","CANCELLED","FAILED").contains(status),
                "请选择已经结束的固定评测");
        var rows=paired(plan,id,candidate,ReportQuery.ANSWERS,null,null);
        var names=names(rows);
        // 这里按题去重，只有同一任务中每题恰好一遍的直接回放才可无歧义地沿用 A。
        boolean reuseA="COMPLETED".equals(status)&&"DIRECT".equals(plan.mode())&&plan.repeats()==1
                &&plan.basis().isBlank()&&rows.stream().allMatch(row->row.a()!=null&&"DONE".equals(row.a().status()));
        return new AnswerIndex(id,plan.title(),plan.targets().size(),names,rows,holdouts.saved(id),reuseA);
    }
    // 同一响应里的任务状态、总进度和配对明细取同一读视图。避免恰逢一通完成时总数先于明细增加。
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> report(String id,String candidate) {
        var plan=planner.get(id);
        Map<Take,DecisionScope.Source> sources=new IdentityHashMap<>();
        var rows=paired(plan,id,candidate,ReportQuery.REPORT,sources,null);
        Map<String,Object> report=new LinkedHashMap<>(db.queryForMap("""
            SELECT id,title,mode,scope,status,notice,total,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created
            FROM vl_job WHERE id=?
            """,id));
        boolean two=plan.targets().size()>=2 || !plan.basis().isBlank();
        List<Integer> waitsA=new ArrayList<>(),waitsB=new ArrayList<>();
        for(var row:rows){
            var ta=timings(row.a());var tb=timings(row.b());
            for(int i=0;i<ta.size();i++){
                Integer va=ta.get(i).waitMs();
                Integer vb=tb.size()>i?tb.get(i).waitMs():null;
                if(va==null || va<0 || (two && (vb==null || vb<0)))continue;
                waitsA.add(va);
                if(two)waitsB.add(vb);
            }
        }
        var a=summary(rows.stream().map(Row::a).toList());
        var b=summary(rows.stream().map(Row::b).toList());
        a.put("p95",p95(waitsA));
        if(two)b.put("p95",p95(waitsB));
        report.put("timed",waitsA.size());
        if(plan.scope().equals("FIXED")){
            var summary=holdouts.saved(id);
            if(summary!=null)report.put("cohort",summary);
        }
        report.put("a",a);report.put("b",b);report.put("paired",two);
        report.put("rows",rows);report.put("plan",plan);
        var names=names(rows);
        for(String key:plan.targets()) names.computeIfAbsent(key,k->{
            var t=targets.get(k);return t.name()+" · "+t.revision();
        });
        report.put("names",names);
        if(!"LIVE".equals(plan.scope()))report.put("scopeAnalysis",DecisionScope.report(rows,sources,names,two));
        if(plan.scope().equals("FIXED")) report.put("missing",db.queryForList("""
            SELECT r.id,r.slot,r.round_no roundNo,r.status,s.title FROM vl_run r JOIN vl_sample s ON s.id=r.sample_id
            WHERE r.job_id=? AND r.status IN ('CANCELLED','FAILED') ORDER BY r.ordinal_no
            """,id));
        report.put("candidate",candidate);
        report.put("finished",db.queryForObject("SELECT COUNT(*) FROM vl_run WHERE job_id=? AND reused_id IS NULL AND status IN ('DONE','FAILED')",Integer.class,id));
        return report;
    }

    public void review(String id,Review r) {
        require(r.verdict()!=null && Set.of("OK","ISSUE","UNSURE").contains(r.verdict()),"请选择复听意见");
        require(r.note()!=null && r.note().length()<=600,"复听备注最多 600 字");
        int n=db.update("""
            INSERT INTO vl_review(run_id,verdict,note)
            SELECT id,?,? FROM vl_run WHERE id=? AND status IN ('DONE','FAILED')
            """,r.verdict(),r.note().strip(),id);
        require(n==1,"该通话还未完成");
    }
}
