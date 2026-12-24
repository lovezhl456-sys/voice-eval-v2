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
            UPDATE vl_job SET ended=IF(status='QUEUED',NOW(3),NULL),
            status=IF(status='QUEUED','CANCELLED','STOPPING')
            WHERE id=? AND status IN ('QUEUED','RUNNING')
            """,id);
        require(changed==1,"该任务已停止或已结束");
        db.update("UPDATE vl_run SET status='CANCELLED' WHERE job_id=? AND status='QUEUED'",id);
    }

    public List<Map<String,Object>> list() {return page("ALL",0,300);}

    public List<Map<String,Object>> page(String scope,int offset,int limit){
        return summaries(scope,offset,limit,false);
    }

    // 两类队列共享一条排序和分页规则。仅返回进度，实验计划和结果仍由实验模块鉴权读取。
    public List<Map<String,Object>> summaries(String scope,int offset,int limit,boolean includeLab){
        require(offset>=0 && limit>0 && limit<=300,"页号或页容量不合法");
        return db.queryForList("""
            SELECT j.id,j.title,j.status,j.scope,j.mode,j.total,j.notice,j.experiment,j.durationMs,j.score,
              SUM(j.status IN ('RUNNING','STOPPING','QUEUED')) OVER() activeCount,
              DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%sZ') created,
              IF(j.experiment,j.status IN ('COMPLETED','FAILED'),(SELECT count(*) FROM vl_run r
                WHERE r.job_id=j.id AND r.reused_id IS NULL AND r.status IN ('DONE','FAILED'))) done,
              IF(j.experiment,j.status='FAILED',(SELECT count(*) FROM vl_run r
                WHERE r.job_id=j.id AND r.reused_id IS NULL AND r.status='FAILED')) failed,
              (SELECT MAX(ordinal_no) FROM vl_run r WHERE r.job_id=j.id AND r.reused_id IS NULL AND r.status='RUNNING') currentNo,
              j.basis,j.variants
            FROM (
                SELECT id,title,status,scope,mode,total,notice,created,0 experiment,NULL durationMs,NULL score,
                       plan->>'$.basis' basis,JSON_LENGTH(plan->'$.targets') variants
                FROM vl_job
                UNION ALL
                SELECT id,title,status,kind,kind,1,notice,created,1,
                       result->>'$.duration',result->>'$.score',NULL,0 FROM vl_lab_job WHERE ?
            ) j WHERE (?='ALL' OR j.scope=?) AND (?<>'ACTIVE' OR j.status IN ('RUNNING','STOPPING','QUEUED'))
            ORDER BY (j.status IN ('RUNNING','STOPPING')) DESC,(j.status='QUEUED') DESC,
                IF(j.status='QUEUED',j.created,NULL),j.created DESC,j.id DESC LIMIT ? OFFSET ?
            """,includeLab,scope.equals("ACTIVE")?"ALL":scope,scope,scope,limit,offset);
    }
}
