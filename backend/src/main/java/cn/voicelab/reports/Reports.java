package cn.voicelab.reports;

import cn.voicelab.evaluation.Observation;

import cn.voicelab.common.*;
import cn.voicelab.jobs.*;
import cn.voicelab.systems.*;
import java.util.*;
import java.util.stream.Stream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public class Reports {
    public record Review(String verdict,String note) {}
    public record Take(String id,String slot,String target,String status,Observation result,
                       String caller,String assistant,String mixed,Review review){}
    public record Row(String sample,String title,String mode,String fingerprint,Integer originalNo,int round,
                      Take a,Take b,String change) {}
    private record Key(String sample,int round) {}
    private final JdbcTemplate db;
    private final Planner planner;
    private final Targets targets;

    public Reports(JdbcTemplate db,Planner planner,Targets targets){
        this.db=db;this.planner=planner;this.targets=targets;
    }

    private void attach(Map<Key,Row> data,String job,String basisSlot,String candidate){
        db.query("""
            SELECT r.*,s.title,s.fingerprint,s.mode,s.original_no,v.verdict,v.note FROM vl_run r
            JOIN vl_sample s ON s.id=r.sample_id
            LEFT JOIN vl_review v ON v.id=(SELECT MAX(id) FROM vl_review WHERE run_id=COALESCE(r.reused_id,r.id))
            WHERE r.job_id=? ORDER BY r.ordinal_no
            """,rs->{
                String slot=rs.getString("slot");
                boolean basis=!basisSlot.isBlank();
                if(basis && !slot.equals(basisSlot))return;
                if(!basis && !slot.equals("A") && !slot.equals(candidate))return;
                var key=new Key(rs.getString("sample_id"),rs.getInt("round_no"));
                Row old=data.get(key);
                if(basis && old==null)return;
                String result=rs.getString("result");
                Review review=rs.getString("verdict")==null?null:new Review(rs.getString("verdict"),rs.getString("note"));
                var take=new Take(rs.getString("reused_id")==null?rs.getString("id"):rs.getString("reused_id"),slot,rs.getString("target_id"),rs.getString("status"),
                        result==null?null:Json.read(result,Observation.class),rs.getString("caller"),
                        rs.getString("assistant"),rs.getString("mixed"),review);
                Take a=old==null?null:old.a(), b=old==null?null:old.b();
                if(basis || slot.equals("A"))a=take;else b=take;
                data.put(key,new Row(key.sample(),rs.getString("title"),rs.getString("mode"),
                        rs.getString("fingerprint"),(Integer)rs.getObject("original_no"),key.round(),a,b,change(a,b)));
            },job);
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

    public Map<String,Object> report(String id,String candidate) {
        var plan=planner.get(id);
        require(candidate.matches("[B-E]") && candidate.charAt(0)-65<Math.max(plan.targets().size(),2),"该版本不在计划中");
        Map<String,Object> report=new LinkedHashMap<>(db.queryForMap("""
            SELECT id,title,mode,scope,status,notice,total,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created
            FROM vl_job WHERE id=?
            """,id));
        var table=new LinkedHashMap<Key,Row>();
        attach(table,id,"",candidate);
        if(!plan.basis().isBlank())attach(table,plan.basis(),plan.basisSlot(),candidate);
        var rows=new ArrayList<>(table.values());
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
        report.put("a",a);report.put("b",b);report.put("paired",two);
        report.put("rows",rows);report.put("plan",plan);
        Map<String,String> names=new LinkedHashMap<>();
        rows.stream().flatMap(r->Stream.of(r.a(),r.b())).filter(Objects::nonNull).map(Take::target)
                .distinct().forEach(key->{var t=targets.get(key); names.put(key,t.name()+" · "+t.revision());});
        for(String key:plan.targets()) names.computeIfAbsent(key,k->{
            var t=targets.get(k);return t.name()+" · "+t.revision();
        });
        report.put("names",names);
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
