package cn.voicelab.jobs;

import cn.voicelab.common.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Jobs {
    private final JdbcTemplate db;
    private final Planner planner;
    public Jobs(JdbcTemplate db,Planner planner){this.db=db;this.planner=planner;}

    @Transactional
    public Plan.Ticket submit(Plan.Submit body,boolean admin) {
        Plan plan=planner.preview(body.input(),false,false);
        require(plan.signature().equals(body.signature()),"计划已更改，请重新预检");
        if(plan.external()){
            require(admin && body.authorized(),"请在管理授权中确认外发范围和预算");
            require(body.budget()!=null && body.budget().scale()<=6 && body.budget().compareTo(plan.estimate())>=0
                    && body.budget().compareTo(BigDecimal.valueOf(10000))<=0,"预算不足或超过批次上限");
        }
        var ticket=enqueue(plan,body.requestId());
        if(plan.external()) db.update("""
            INSERT INTO vl_authorization(job_id,budget,reserved,signature,disclosure)
            VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE job_id=job_id
            """,ticket.jobId(),body.budget(),plan.estimate(),plan.signature(),Json.write(plan.disclosure()));
        return ticket;
    }

    @Transactional
    public Plan.Ticket demo(String basis,String requestId){return enqueue(planner.demo(basis),requestId);}

    private Plan.Ticket enqueue(Plan plan,String requestId) {
        require(requestId!=null && requestId.matches("[a-zA-Z0-9_-]{12,80}"),"请使用新的请求编号");
        String job=UUID.randomUUID().toString();
        db.update("""
            INSERT INTO vl_job(id,request_id,title,mode,scope,status,plan,basis,total)
            VALUES (?,?,?,?,?,'QUEUED',?,?,?) ON DUPLICATE KEY UPDATE id=id
            """,job,requestId,plan.title(),plan.mode(),plan.scope(),Json.write(plan),
                plan.basis().isBlank()?null:plan.basis(),plan.total());
        // 并发重试可能在前一次预检的读视图之后提交。用当前读取回已经落库的任务和计划。
        var ticket=db.queryForMap("SELECT id,plan FROM vl_job WHERE request_id=? FOR UPDATE",requestId);
        String existing=(String)ticket.get("id");
        if(!job.equals(existing)){
            require(Json.read(ticket.get("plan").toString(),Plan.class).signature().equals(plan.signature()),"此提交编号属于其他计划");
            return new Plan.Ticket(existing);
        }
        List<Object[]> rows=new ArrayList<>();
        for(int round=1;round<=plan.repeats();round++){
            for(int i=0;i<plan.samples().size();i++){
                for(int j=0;j<plan.targets().size();j++){
                    int index=(i+round-1+j)%plan.targets().size();
                    String slot=plan.basis().isEmpty()?String.valueOf((char)(65+index)):"B";
                    rows.add(new Object[]{UUID.randomUUID().toString(),job,rows.size()+1,plan.samples().get(i),
                            slot,plan.targets().get(index),round});
                }
            }
        }
        db.batchUpdate("""
            INSERT INTO vl_run(id,job_id,ordinal_no,sample_id,slot,target_id,round_no,status)
            VALUES(?,?,?,?,?,?,?,'QUEUED')
            """,rows);
        return new Plan.Ticket(job);
    }

    @Transactional
    public void cancel(String id) {
        int changed=db.update("""
            UPDATE vl_job SET ended=IF(status='QUEUED',NOW(3),NULL),
            status=IF(status='QUEUED','CANCELLED','STOPPING')
            WHERE id=? AND status IN ('QUEUED','RUNNING')
            """,id);
        require(changed==1,"该任务已停止或已结束");
        db.update("UPDATE vl_run SET status='CANCELLED' WHERE job_id=? AND status='QUEUED'",id);
    }

    public List<Map<String,Object>> list() {
        return db.queryForList("""
            SELECT j.id,j.title,j.status,j.scope,j.mode,j.total,j.notice,
              DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%sZ') created,
              (SELECT count(*) FROM vl_run r WHERE r.job_id=j.id AND r.status IN ('DONE','FAILED')) done,
              (SELECT count(*) FROM vl_run r WHERE r.job_id=j.id AND r.status='FAILED') failed,
              (SELECT MAX(ordinal_no) FROM vl_run r WHERE r.job_id=j.id AND r.status='RUNNING') currentNo,
              j.plan->>'$.basis' basis,JSON_LENGTH(j.plan->'$.targets') variants
            FROM vl_job j ORDER BY (status IN ('RUNNING','STOPPING')) DESC,
                (status='QUEUED') DESC,created DESC LIMIT 300
            """);
    }
}
