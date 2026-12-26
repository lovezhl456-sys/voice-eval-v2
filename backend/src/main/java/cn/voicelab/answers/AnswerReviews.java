package cn.voicelab.answers;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;

@Service
public final class AnswerReviews {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final AnswerSources sources;
    public AnswerReviews(JdbcTemplate db,TransactionTemplate tx,AnswerSources sources){
        this.db=db;this.tx=tx;this.sources=sources;
    }
    public record Checklist(String subject,String condition,String point,Integer cueMs){
        Checklist checked(String decision,int duration){
            String target=Objects.toString(subject,"");
            String detail=Objects.toString(condition,"");
            String text=Objects.toString(point,"").strip();
            require(Set.of("","YES","NO","UNCLEAR").contains(target)
                    &&Set.of("","YES","NO","UNCLEAR","NA").contains(detail),"请核对对象和补充条件");
            require(text.length()<=200,"复查要点请控制在 200 字以内");
            require(cueMs==null||(cueMs>=0&&cueMs<duration),"听点必须位于这通实播录音内");
            if("COMPLETE".equals(decision)){
                require((target.isEmpty()||"YES".equals(target))&&Set.of("","YES","NA").contains(detail),
                        "对象或条件遗漏、未听清时，不能同时标为完整回应");
            }
            if(target.isEmpty()&&detail.isEmpty()&&text.isEmpty()&&cueMs==null)return null;
            return new Checklist(target,detail,text,cueMs);
        }
    }
    public record Review(String id,int version,String evidence,String task,String otherTask,String decision,String reviewer,
                         String note,String created,Checklist checklist){}
    public record Attempt(String id,String run,int version,String state,String evidence,String asr,String judge,
                          String notice,String updated,AnswerEngine.Result result,String model){}
    public record History(List<Attempt> tasks,List<Review> reviews){}
    // 任务按实际采集批次找回。沿用基线时，返回原通话所在的批次，不重复统计一次。
    public List<Map<String,Object>> recent(){
        return db.queryForList("""
            SELECT r.job_id job,j.title,r.slot,COUNT(*) total,COUNT(DISTINCT t.run_id) calls,
                SUM(t.state IN ('RUNNING','QUEUED')) activeCount,SUM(t.state='DONE') doneCount,
                SUM(t.state IN ('PAUSED','INTERRUPTED','FAILED')) pausedCount,
                DATE_FORMAT(MAX(t.updated),'%Y-%m-%dT%H:%i:%sZ') updated,
                COALESCE(MIN(IF(t.state IN ('RUNNING','QUEUED'),t.run_id,NULL)),
                         MIN(IF(t.state<>'DONE',t.run_id,NULL)),MIN(t.run_id)) focus
            FROM vl_answer_task t JOIN vl_run r ON r.id=t.run_id JOIN vl_job j ON j.id=r.job_id
            GROUP BY r.job_id,j.title,r.slot
            ORDER BY (SUM(t.state IN ('RUNNING','QUEUED'))>0) DESC,MAX(t.updated) DESC,r.job_id,r.slot LIMIT 40
            """);
    }
    public record Pulse(String id,String run,int version,String state,String notice,boolean hasText){}
    // 轮询只核对未完成任务的状态，转写就绪或任务结束后再读取对应的通话。
    public List<Pulse> pulse(List<String> tasks){
        require(tasks!=null&&!tasks.isEmpty()&&tasks.size()<=120&&new HashSet<>(tasks).size()==tasks.size()
                &&tasks.stream().allMatch(k->k!=null&&k.matches("[0-9a-f]{64}")),"请指定本批的核对任务");
        return db.query("""
            SELECT id,run_id,version,state,notice,result IS NOT NULL FROM vl_answer_task WHERE id IN (
            """+String.join(",",Collections.nCopies(tasks.size(),"?"))+")",(r,n)->new Pulse(r.getString(1),
                r.getString(2),r.getInt(3),r.getString(4),r.getString(5),r.getBoolean(6)),tasks.toArray());
    }
    // 列表不拉取录音、转写引擎或原报告。相同通话的不同模型和人工判断各自留存。
    public History status(List<String> ids){
        AnswerSources.validate(ids,120);
        String marks=String.join(",",Collections.nCopies(ids.size(),"?"));
        var tasks=db.query("""
            SELECT id,run_id,version,state,evidence,asr,judge_hash,notice,
              DATE_FORMAT(updated,'%Y-%m-%dT%H:%i:%sZ'),result,asr_model
            FROM vl_answer_task WHERE run_id IN (
            """+marks+") ORDER BY seq DESC",(r,n)->new Attempt(r.getString(1),r.getString(2),r.getInt(3),
                r.getString(4),r.getString(5),r.getString(6),r.getString(7),r.getString(8),r.getString(9),
                r.getString(10)==null?null:Json.read(r.getString(10),AnswerEngine.Result.class),r.getString(11)),ids.toArray());
        var reviews=db.query("""
            SELECT run_id,version,evidence,task_id,other_task_id,decision,reviewer,note,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ'),checklist
            FROM vl_answer_review WHERE run_id IN (
            """+marks+") ORDER BY version DESC,run_id",(r,n)->new Review(r.getString(1),r.getInt(2),r.getString(3),
                r.getString(4),r.getString(5),r.getString(6),r.getString(7),r.getString(8),r.getString(9),
                r.getString(10)==null?null:Json.read(r.getString(10),Checklist.class)),ids.toArray());
        return new History(tasks,reviews);
    }
    public record Request(String run,String evidence,int version,String task,String otherTask,String decision,String reviewer,
                          String note,Checklist checklist){}
    public int review(Request r){
        require(r!=null&&r.version()>=0&&r.decision()!=null&&
                Set.of("DIRECT","GENERAL","CLARIFY","OFF_TOPIC","UNKNOWN","NO_AUDIO","COMPLETE","NECESSARY","PARTIAL","CHECK_TASK").contains(r.decision()),
                "请选择人工复听结论");
        String reviewer=Problem.label(r.reviewer(),80,"复核人");
        String note=Objects.toString(r.note(),"").strip();
        require(note.length()<=800,"复核说明请控制在 800 字以内");
        var scan=sources.get(r.run()).scan();
        if(scan.evidence().isBlank()||!scan.evidence().equals(r.evidence()))
            throw new Problem(409,"录音依据已变化，请重新读取双方证据");
        var checklist=r.checklist()==null?null:r.checklist().checked(r.decision(),scan.durationMs());
        if(Set.of("COMPLETE","NECESSARY","PARTIAL").contains(r.decision()))
            require(scan.required()&&scan.assistant()!=null&&scan.assistant().peak()>0,
                    "助手声道没有可复核的声音，请核对采集情况");
        return tx.execute(s->{
            db.queryForObject("SELECT id FROM vl_run WHERE id=? FOR UPDATE",String.class,r.run());
            int latest=db.queryForObject("SELECT COALESCE(MAX(version),0) FROM vl_answer_review WHERE run_id=?",
                    Integer.class,r.run());
            if(r.version()!=latest)throw new Problem(409,"这通录音已有新的复核意见，请刷新后核对版本。草稿仍在");
            require(r.otherTask()==null||r.task()!=null,"请选择已完成的第一路转写依据");
            if(r.task()!=null){
                require(db.queryForObject("""
                    SELECT COUNT(DISTINCT asr_model) FROM vl_answer_task WHERE id IN (?,?) AND run_id=? AND evidence=? AND state='DONE'
                    """,Integer.class,r.task(),r.otherTask(),r.run(),r.evidence())==(r.otherTask()==null?1:2),"核对依据与当前通话不符");
            }
            db.update("""
                INSERT INTO vl_answer_review(run_id,version,evidence,task_id,other_task_id,decision,reviewer,note,checklist)
                VALUES(?,?,?,?,?,?,?,?,?)
                """,r.run(),latest+1,r.evidence(),r.task(),r.otherTask(),r.decision(),reviewer,note,
                    checklist==null?null:Json.write(checklist));
            return latest+1;
        });
    }
}
