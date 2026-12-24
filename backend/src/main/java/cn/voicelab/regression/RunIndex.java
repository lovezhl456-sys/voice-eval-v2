package cn.voicelab.regression;

import cn.voicelab.common.*;
import cn.voicelab.regression.RegressionSpec.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class RunIndex {
    private final JdbcTemplate db;
    private final RunReports reports;
    private final PlanBook book;
    private final Permits permits;
    RunIndex(JdbcTemplate db,RunReports reports,PlanBook book,Permits permits){
        this.db=db;this.reports=reports;this.book=book;this.permits=permits;
    }
    @Transactional(readOnly=true)
    public Object plan(String id,boolean admin){
        var p=book.get(id,false);
        var d=p.definition();
        return Map.of("plan",p,"versions",book.revisions(id),"source",book.source(p),
                "upcoming",d.settings().calendar().preview(System.currentTimeMillis()),"permit",admin?permits.active(id):Map.of(),
                "allowGrants",admin&&permits.allowed(),"enabled",book.canRun(),"open",book.open(id));
    }

    private static final String ROW="""
        SELECT r.id,r.plan_id planId,r.revision,r.created_ms created,r.due_ms due,r.origin,
          r.status,r.outcome `signal`,r.notice,r.report_no reportNo,r.spec->>'$.settings.name' name,
          r.spec->>'$.total' total,r.spec->>'$.estimate' estimate,COUNT(*) OVER() matched,
          (SELECT count(*) FROM vl_reg_task t JOIN vl_run c ON t.job_id=c.job_id
           WHERE t.run_id=r.id AND c.status IN ('DONE','FAILED') AND c.reused_id IS NULL) done,
          (SELECT COUNT(*) FROM vl_reg_task t JOIN vl_job j ON j.id=t.job_id WHERE t.run_id=r.id AND j.status='PAUSED') paused,
          (SELECT result->>'$.manual' FROM vl_reg_report WHERE run_id=r.id AND version=r.report_no) manual
        FROM vl_reg_run r
        """;
    public List<Map<String,Object>> list(String plan,String filter,int offset,int limit){
        require(offset>=0&&limit>=1&&limit<=100,"轮次分页不合法");
        return db.queryForList(ROW+"""
            WHERE (?='' OR plan_id=?) AND (?='' OR status=? OR (?='ISSUE' AND
             (status IN ('REPORT_ERROR','BLOCKED') OR outcome IN ('执行异常','发现退步','触发阻断')))
             OR (?='REVIEW' AND EXISTS (SELECT 1 FROM vl_reg_report a WHERE a.run_id=r.id AND a.version=r.report_no
                AND CAST(a.result->>'$.manual' AS UNSIGNED)>0)))
            ORDER BY r.created_ms DESC,r.id LIMIT ? OFFSET ?
            """,plan,plan,filter,filter,filter,filter,limit,offset);
    }
    @Transactional(readOnly=true)
    public Object run(String id){
        var state=db.queryForList(ROW+" WHERE r.id=?",id).stream().findFirst()
                .orElseThrow(()->new Problem(404,"轮次不存在"));
        var data=Json.read(db.queryForObject("SELECT spec FROM vl_reg_run WHERE id=?",String.class,id),Definition.class);
        return Map.of("run",state,"definition",data,"tasks",reports.tasks(id),"reports",reports.history(id));
    }

    public Map<String,Object> dashboard(){
        var counts=db.queryForMap("""
            SELECT COUNT(*) rounds,COALESCE(SUM(status='WAITING'),0) waiting,
             COALESCE(SUM(status='RUNNING'),0) running,
             COALESCE(SUM(status IN ('REPORT_ERROR','BLOCKED') OR outcome IN ('执行异常','发现退步','触发阻断')),0) issues,
             COALESCE(SUM(outcome='待复听' OR CAST(a.result->>'$.manual' AS UNSIGNED)>0),0) reviews
            FROM vl_reg_run r LEFT JOIN vl_reg_report a ON a.run_id=r.id AND a.version=r.report_no
            """);
        var upcoming=db.queryForList("""
            SELECT id,name,next_due nextDue,definition->>'$.settings.calendar.zone' zone
            FROM vl_reg_plan p JOIN vl_reg_version v ON p.id=v.plan_id AND p.revision=v.revision
            WHERE state='ACTIVE' AND next_due IS NOT NULL ORDER BY next_due LIMIT 8
            """);
        var streaks=db.queryForList("""
            SELECT plan_id planId, MAX(name) name,COUNT(*) streak FROM (
              SELECT plan_id,spec->>'$.settings.name' name,
               SUM(IF(outcome IN ('执行异常','发现退步','触发阻断'),0,1))
               OVER(PARTITION BY plan_id ORDER BY created_ms DESC,id ROWS UNBOUNDED PRECEDING) cleared
              FROM vl_reg_run WHERE status='FINISHED'
            ) seq WHERE cleared=0 GROUP BY plan_id HAVING COUNT(*)>=2 LIMIT 5
            """);
        return Map.of("counts",counts,"upcoming",upcoming,"streaks",streaks,"recent",list("","",0,3),
                "plans",db.queryForObject("SELECT count(*) FROM vl_reg_plan",Integer.class),"enabled",book.canRun());
    }
}
