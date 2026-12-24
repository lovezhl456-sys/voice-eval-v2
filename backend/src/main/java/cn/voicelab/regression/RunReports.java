package cn.voicelab.regression;

import cn.voicelab.common.*;
import cn.voicelab.jobs.*;
import cn.voicelab.reports.*;
import cn.voicelab.reports.BatchSource.Line;
import cn.voicelab.reports.BatchSource.Entry;
import cn.voicelab.regression.RegressionSpec.Definition;
import java.util.*;
import java.math.BigDecimal;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

/** 自动报告只读执行证据，重算永远不创建任务。发布验收仍走原有人工确认。 */
@Service
public class RunReports {
    private final Comparisons comparisons;
    private final Planner planner;
    private final JdbcTemplate db;
    RunReports(Comparisons comparisons,Planner planner,JdbcTemplate db){
        this.comparisons=comparisons;this.planner=planner;this.db=db;
    }
    public record Pair(Comparisons.Request request,Map<String,Object> report) {}

    public List<Map<String,Object>> tasks(String run){
        return db.queryForList("""
            SELECT j.id,j.title,j.status,j.total,j.notice,t.seq,
                   SUM(r.status IN ('DONE','FAILED') AND r.reused_id IS NULL) done,
                   SUM(r.status='FAILED') failed
            FROM vl_reg_task t JOIN vl_job j ON t.job_id=j.id JOIN vl_run r ON j.id=r.job_id
            WHERE t.run_id=? GROUP BY j.id,t.seq ORDER BY t.seq
            """,run);
    }
    public List<Map<String,Object>> history(String run){
        return db.queryForList("""
            SELECT version,created_ms created,result->>'$.signal' `signal`,digest
            FROM vl_reg_report WHERE run_id=? ORDER BY version DESC
            """,run);
    }
    public Object load(String id,int version){
        return db.query("SELECT result FROM vl_reg_report WHERE run_id=? AND version=?",
                (rs,i)->Json.parse(rs.getString(1)),id,version).stream().findFirst()
                .orElseThrow(()->new Problem(404,"该轮报告不存在"));
    }

    @Transactional
    public int calculate(String id){
        var saved=db.queryForList("SELECT status,spec,report_no FROM vl_reg_run WHERE id=? FOR UPDATE",id);
        if(saved.isEmpty())throw new Problem(404,"轮次不存在");
        var row=saved.get(0);
        var definition=Json.read(row.get("spec").toString(),Definition.class);
        var settings=definition.settings();
        var tasks=tasks(id);
        int version=((Number)row.get("report_no")).intValue();
        require(!tasks.isEmpty()&&tasks.stream().allMatch(t->
                Set.of("COMPLETED","FAILED","PARTIAL","INTERRUPTED","CANCELLED").contains(t.get("status"))),
                "须等待本轮所有任务结束");
        var pairs=new ArrayList<Pair>();
        int lost=0,fixed=0,manual=0,unknown=0;
        boolean hard=false,notReady=false;
        var affected=new HashSet<String>();
        var severe=new HashSet<String>();
        var manualKeys=new HashSet<String>();
        Line reference=settings.baseline();
        BigDecimal cost=BigDecimal.ZERO;
        int charged=0;
        var revisions=new ArrayList<String>();
        for(var t:tasks){
            String job=t.get("id").toString();
            var plan=planner.get(job);
            var charges=db.queryForList("""
                SELECT result FROM vl_run WHERE job_id=? AND result IS NOT NULL AND reused_id IS NULL
                """,String.class,job);
            for(String raw:charges){
                var value=BatchSource.observedCost(raw);
                if(value!=null){cost=cost.add(BigDecimal.valueOf(value));charged++;}
            }
            if(settings.baseline()==null)continue;
            if(settings.rerun())reference=new Line(job,"A");
            int candidates=settings.rerun()?plan.targets().size()-1:1;
            for(int i=0;i<candidates;i++){
                var line=new Line(job,Character.toString(66+i));
                var request=new Comparisons.Request(List.of(reference,line),settings.gate(),"",
                        settings.rerun()?"ALL":"FOLLOWUP");
                var result=comparisons.analyze(request);
                var summary=(Map<?,?>)((List<?>)result.get("columns")).get(1);
                lost+=count(summary,"regressed");fixed+=count(summary,"fixed");
                unknown+=count(summary,"unknown");
                for(Object item:(List<?>)result.get("rows")){
                    var cell=(Comparisons.Cell)item;
                    Entry e=cell.calls().get(1);
                    if(e==null)continue;
                    if(e.needsReview()){manual++;manualKeys.add(cell.key());}
                    if(e.severe())severe.add(cell.key());
                    if(e.needsReview()||e.severe()||"FAILED".equals(e.status())||Boolean.FALSE.equals(e.good()))
                        affected.add(cell.key());
                }
                hard|=summary.get("decision").equals("不通过");
                notReady|=Set.of("待验证","仅观察").contains(summary.get("decision"));
                pairs.add(new Pair(request,result));
                revisions.add(result.get("revision").toString());
            }
        }
        var failed=tasks.stream().filter(t->!t.get("status").equals("COMPLETED")).count();
        boolean small=settings.samples().size()<20;
        String signal=failed>0?"执行异常":settings.baseline()==null?"待指定基线":
                lost>0?"发现退步":hard?"触发阻断":manual>0?"待复听":unknown>0?"证据不足":"未发现新增退步";
        String decision=settings.baseline()==null?"仅采集":hard?"不通过":
                failed>0||notReady||small?"待验证":settings.gate().assessment().equals("TIMING")?"时序通过":"达到设定门槛";
        var data=new LinkedHashMap<String,Object>();
        data.put("affected",affected.size());data.put("severe",severe.size());data.put("manualItems",manualKeys.size());
        data.put("signal",signal);data.put("decision",decision);data.put("small",small);
        data.put("tasks",tasks);data.put("pairs",pairs);data.put("regressed",lost);data.put("fixed",fixed);
        data.put("manual",manual);data.put("unknown",unknown);data.put("charged",charged);
        data.put("cost",charged==0?null:cost);data.put("total",definition.total());
        String digest=Json.digest(List.of(revisions,definition.signature(),signal,affected.size(),severe.size(),manualKeys.size()));
        if(version>0&&digest.equals(db.queryForObject("SELECT digest FROM vl_reg_report WHERE run_id=? AND version=?",
                String.class,id,version)))return version;
        db.update("INSERT INTO vl_reg_report(run_id,version,created_ms,digest,result) VALUES(?,?,?,?,?)",
                id,++version,System.currentTimeMillis(),digest,Json.write(data));
        db.update("UPDATE vl_reg_run SET status='FINISHED',outcome=?,report_no=?,notice='' WHERE id=?",signal,version,id);
        return version;
    }

    private int count(Map<?,?> data,String key){return ((Number)data.get(key)).intValue();}
}
