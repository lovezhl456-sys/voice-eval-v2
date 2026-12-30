package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 只读任务索引，实验摘要仅在管理授权下可见。 */
@Service
public class TaskFeed {
    private final JdbcTemplate db;
    public TaskFeed(JdbcTemplate db){this.db=db;}

    public List<Map<String,Object>> list() {return page("ALL",0,300);}

    public List<Map<String,Object>> page(String scope,int offset,int limit){
        return summaries(scope,offset,limit,false);
    }

    // 两类队列共享一条排序和分页规则。仅返回进度，实验计划和结果仍由实验模块鉴权读取。
    public List<Map<String,Object>> summaries(String scope,int offset,int limit,boolean includeLab){
        return summaries(scope,offset,limit,includeLab,"","");
    }

    public List<Map<String,Object>> summaries(String scope,int offset,int limit,boolean includeLab,String q,String state){
        require(q.length()<=160,"搜索词最多 160 字");
        String term=q.strip();
        require(offset>=0 && limit>0 && limit<=300,"页号或页容量不合法");
        return db.queryForList("""
            SELECT j.id,j.title,j.status,j.scope,j.mode,j.total,j.notice,j.experiment,j.durationMs,j.score,j.annotation,
              SUM(j.status IN ('RUNNING','STOPPING','QUEUED','PAUSING')) OVER() activeCount,
              SUM(j.status='PAUSED') OVER() pausedCount,COUNT(*) OVER() matched,
              DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%sZ') created,
              COALESCE(j.segments,IF(j.experiment,j.status IN ('COMPLETED','FAILED'),(SELECT count(*) FROM vl_run r
                WHERE r.job_id=j.id AND r.reused_id IS NULL AND r.status IN ('DONE','FAILED')))) done,
              IF(j.experiment,j.status='FAILED',(SELECT count(*) FROM vl_run r
                WHERE r.job_id=j.id AND r.reused_id IS NULL AND r.status='FAILED')) failed,
              (SELECT MAX(ordinal_no) FROM vl_run r WHERE r.job_id=j.id AND r.reused_id IS NULL AND r.status='RUNNING') currentNo,
              j.basis,j.variants
            FROM (
                SELECT id,title,status,scope,mode,total,notice,created,0 experiment,NULL durationMs,NULL score,
                       plan->>'$.basis' basis,JSON_LENGTH(plan->'$.targets') variants,NULL annotation,NULL segments
                FROM vl_job f WHERE (?='' OR LOCATE(?,CONCAT_WS(' ',f.id,f.title))>0 OR EXISTS (
                    SELECT 1 FROM vl_run r JOIN vl_target t ON t.id=r.target_id
                    WHERE r.job_id=f.id AND LOCATE(?,CONCAT_WS(' ',t.name,t.revision))>0))
                UNION ALL
                SELECT id,title,status,kind,kind,1,notice,created,1,
                       result->>'$.duration',result->>'$.score',NULL,0,NULL,NULL FROM vl_lab_job l WHERE ?
                    AND (?='' OR LOCATE(?,CONCAT_WS(' ',l.id,l.title))>0 OR EXISTS (
                    SELECT 1 FROM vl_target t WHERE t.id IN (l.plan->>'$.input.customer',l.plan->>'$.input.assistant')
                    AND LOCATE(?,CONCAT_WS(' ',t.name,t.revision))>0) OR EXISTS (
                    SELECT 1 FROM vl_role r WHERE r.id IN (l.plan->>'$.input.policy',l.plan->>'$.input.judge')
                    AND LOCATE(?,CONCAT_WS(' ',r.name,r.revision))>0))
                UNION ALL
                SELECT t.id,a.title,t.state,'LABEL','LABEL',t.total,t.notice,t.created,1,
                       NULL,NULL,NULL,0,t.annotation_id,t.done
                  FROM vl_label_task t JOIN vl_annotation a ON a.id=t.annotation_id AND a.version=t.base_version
                 WHERE ? AND (?='' OR LOCATE(?,CONCAT_WS(' ',t.id,a.title,a.payload->>'$.batch'))>0)
            ) j WHERE (?='ALL' OR j.scope=?) AND (?<>'ACTIVE' OR j.status IN ('RUNNING','STOPPING','PAUSING','QUEUED'))
              AND (?='' OR j.status=? OR (?='ISSUE' AND j.status IN ('FAILED','PARTIAL','CANCELLED','INTERRUPTED')
                    AND NOT(j.scope='DEMO' AND j.status='PARTIAL')))
            ORDER BY (j.status IN ('RUNNING','STOPPING','PAUSING')) DESC,(j.status='QUEUED') DESC,
                (j.status='PAUSED') DESC,
                IF(j.status='QUEUED',j.created,NULL),j.created DESC,j.id DESC LIMIT ? OFFSET ?
            """,term,term,term,includeLab,term,term,term,term,includeLab,term,term,
                scope.equals("ACTIVE")?"ALL":scope,scope,scope,state,state,state,limit,offset);
    }

    // 只把进行中的请求标识和状态送到工作台页头，避免旧页面反复读取整份拨测历史。
    public Map<String,Object> probePulse(boolean admin){
        if(!admin)return Map.of();
        var rows=db.queryForList("""
            SELECT id,state,COUNT(*) OVER() AS pending FROM vl_probe_trigger
            WHERE state IN ('QUEUED','RESERVED','SENDING','RUNNING','ARCHIVING')
            ORDER BY (state='QUEUED'),due_ms,id LIMIT 1
            """);
        return rows.isEmpty()?Map.of():rows.getFirst();
    }

    // 高频轮询只发汇总变化和当前任务的进度，避免重复读取历史计划和通话事件。
    public Map<String,Object> activity(boolean admin,String job){
        var state=db.queryForMap("""
            SELECT COALESCE(SUM(status IN ('RUNNING','QUEUED','PAUSING','STOPPING')),0) active,
                   COALESCE(SUM(status='PAUSED'),0) paused,COUNT(*) number,
                   MAX(created) latest,MAX(ended) finished,
                   MAX(IF(status='RUNNING',id,NULL)) running,MAX(IF(status='PAUSING',id,NULL)) pausing,
                   MAX(IF(status='STOPPING',id,NULL)) stopping
            FROM (
                 SELECT id,status,created,ended FROM vl_job
                 UNION ALL SELECT id,status,created,ended FROM vl_lab_job WHERE ?
                 UNION ALL SELECT id,state,created,updated FROM vl_label_task WHERE ?
                 UNION ALL SELECT id,state,created,updated FROM vl_inspect_task
                  WHERE ? AND state IN ('QUEUED','RUNNING')
            ) visible_tasks
            """,admin,admin,admin);
        var progress=db.queryForList("""
            SELECT j.id,j.status,COUNT(IF(r.status IN ('DONE','FAILED'),1,NULL)) done,
                COUNT(IF(r.status='RUNNING',1,NULL)) currentCount
            FROM vl_job j LEFT JOIN vl_run r ON r.job_id=j.id AND r.reused_id IS NULL
            WHERE j.status IN ('RUNNING','PAUSING','STOPPING') OR j.id=?
            GROUP BY j.id,j.status ORDER BY j.id
            """,job);
        Object current=progress.stream().filter(row->row.get("id").equals(job)).findFirst().orElse(Map.of());
        return Map.of("active",state.get("active"),"paused",state.get("paused"),
                "revision",Json.digest(List.of(state,progress)),"current",current,"admin",admin,"probe",probePulse(admin));
    }
}
