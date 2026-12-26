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
    private final HoldoutAudit holdouts;
    public Jobs(JdbcTemplate db,Planner planner,HoldoutAudit holdouts){
        this.db=db;this.planner=planner;this.holdouts=holdouts;
    }

    @Transactional
    public Plan.Ticket submit(Plan.Submit body,boolean admin) {
        Plan plan=planner.preview(body.input(),false,false);
        planner.checkLocalAccess(plan,admin);
        require(plan.signature().equals(body.signature()),"计划已更改，请重新预检");
        if(plan.external()){
            require(admin && body.authorized(),"请在管理授权中确认外发范围和预算");
            require(body.budget()!=null && body.budget().scale()<=6 && body.budget().compareTo(plan.estimate())>=0
                    && body.budget().compareTo(BigDecimal.valueOf(10000))<=0,"预算不足或超过批次上限");
        }
        var ticket=enqueue(plan,body.requestId(),body.holdoutStamp());
        if(plan.external()) db.update("""
            INSERT INTO vl_authorization(job_id,budget,reserved,signature,disclosure)
            VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE job_id=job_id
            """,ticket.jobId(),body.budget(),plan.estimate(),plan.signature(),Json.write(plan.disclosure()));
        return ticket;
    }

    @Transactional
    public Plan.Ticket demo(String basis,String requestId){return enqueue(planner.demo(basis),requestId,null);}

    private Plan.Ticket enqueue(Plan plan,String requestId,String stamp) {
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
        holdouts.record(job,plan,stamp);
        List<Object[]> rows=new ArrayList<>();
        List<Object[]> reused=new ArrayList<>();
        int index=0;
        for(var step:plan.steps()){
            index++;
            String run=UUID.randomUUID().toString();
            if(step.reuse())reused.add(new Object[]{run,job,index,step.source()});
            else rows.add(new Object[]{run,job,index,step.sample(),step.slot(),step.target(),step.round()});
        }
        if(!reused.isEmpty())db.batchUpdate("""
            INSERT INTO vl_run(id,job_id,ordinal_no,sample_id,slot,target_id,round_no,status,
                               result,caller,assistant,mixed,reused_id)
            SELECT ?,?,?,sample_id,slot,target_id,round_no,status,result,caller,assistant,mixed,COALESCE(reused_id,id)
            FROM vl_run WHERE id=?
            """,reused);
        db.batchUpdate("""
            INSERT INTO vl_run(id,job_id,ordinal_no,sample_id,slot,target_id,round_no,status)
            VALUES(?,?,?,?,?,?,?,'QUEUED')
            """,rows);
        db.update("""
            UPDATE vl_holdout h JOIN vl_family_member f ON f.family=h.family JOIN vl_run r ON r.sample_id=f.sample_id
            SET h.used_job=COALESCE(h.used_job,?),h.updated=NOW(3)
            WHERE r.job_id=? AND r.reused_id IS NULL AND h.split_name='HOLDOUT'
            """,job,job);
        return new Plan.Ticket(job);
    }

    @Transactional
    public void cancel(String id) {
        int changed=db.update("""
            UPDATE vl_job SET ended=IF(status IN ('QUEUED','PAUSED'),NOW(3),NULL),
            notice=IF(status IN ('QUEUED','PAUSED'),'已停止，剩余通话已取消','正在停止，完成的通话仍可查看'),
            status=IF(status IN ('QUEUED','PAUSED'),'CANCELLED','STOPPING')
            WHERE id=? AND status IN ('QUEUED','RUNNING','PAUSING','PAUSED')
            """,id);
        require(changed==1,"该任务已停止或已结束");
        db.update("UPDATE vl_run SET status='CANCELLED' WHERE job_id=? AND status='QUEUED'",id);
    }
}
