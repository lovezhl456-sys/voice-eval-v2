package cn.voicelab.replay.store;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.replay.compare.TrialDiff;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.loop.LoopTrial;
import cn.voicelab.replay.model.Scene;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import org.slf4j.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.replay.store.RunStore.*;

/** 仅由持有实例互斥锁的调度器调用。每次领取一通，下一通前重新检查正式任务。 */
@Service
public class MediaWorker {
    private static final Logger LOG=LoggerFactory.getLogger(MediaWorker.class);
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final RunStore runs;
    private final Revisions revisions;
    private final Suites suites;
    private final MediaJobs jobs;
    public MediaWorker(JdbcTemplate db,TransactionTemplate tx,RunStore runs,Revisions revisions,Suites suites,MediaJobs jobs){
        this.db=db;this.tx=tx;this.runs=runs;this.revisions=revisions;this.suites=suites;this.jobs=jobs;
    }
    private record Work(Batch batch,Entry entry){}
    private Work claim(){
        // 互斥锁重新取得时不可能另有本机通话在正常执行。崩溃现场只标中断，不自动续播。
        for(String old:db.queryForList("SELECT id FROM vl_media_job WHERE state IN ('RUNNING','STOPPING') FOR UPDATE",String.class))
            finish(old,"INTERRUPTED","前次程序中断，请核对已完成投递后补跑");
        var ready=db.queryForList("""
            SELECT id FROM vl_media_job WHERE state='QUEUED' ORDER BY created,id LIMIT 1 FOR UPDATE SKIP LOCKED
            """,String.class);
        if(ready.isEmpty())return null;
        String id=ready.getFirst();
        var batch=runs.batch(id);
        if(!BuildInfo.CURRENT.digest().equals(batch.build().digest())){
            finish(id,"INTERRUPTED","执行程序已改变，请核对当前版本后重试");return null;
        }
        String record=db.queryForObject("""
            SELECT id FROM vl_media_run WHERE job_id=? AND state='QUEUED' ORDER BY ordinal_no LIMIT 1 FOR UPDATE
            """,String.class,id);
        db.update("UPDATE vl_media_job SET state='RUNNING' WHERE id=?",id);
        db.update("UPDATE vl_media_run SET state='RUNNING',outcome='RUNNING',started_at=CURRENT_TIMESTAMP(3) WHERE id=?",record);
        return new Work(batch,runs.one(record));
    }
    private void finish(String id,String state,String note){
        db.update("UPDATE vl_media_job SET state=?,note=? WHERE id=?",state,note,id);
        db.update("UPDATE vl_media_run SET state=?,outcome=?,note=? WHERE job_id=? AND state='RUNNING'",state,state,note,id);
        boolean skipped=state.equals("INTERRUPTED");
        db.update("UPDATE vl_media_run SET state=?,outcome=?,note=? WHERE job_id=? AND state='QUEUED'",
                skipped?"SKIPPED":state,skipped?"NOT_TESTED":state,note,id);
    }
    private void complete(String id,boolean cancelled){
        String state=jobs.locked(id);
        if("STOPPING".equals(state)){finish(id,"CANCELLED","已停止，完成的投递仍可打开");return;}
        if(!"RUNNING".equals(state))return;
        if(cancelled){finish(id,"INTERRUPTED","执行中断，未自动继续");return;}
        var outcomes=db.queryForList("SELECT outcome FROM vl_media_run WHERE job_id=?",String.class,id);
        String next=outcomes.contains("WAITING")?"QUEUED":
                outcomes.stream().anyMatch(MediaJobs.FAILURES::contains)?"PARTIAL":"COMPLETED";
        db.update("UPDATE vl_media_job SET state=? WHERE id=?",next,id);
    }
    // 其他进程发来的停止和锁连接失效在独立线程观察。媒体回调只读取本机信号。
    private void watch(String id,BooleanSupplier disconnected,AtomicBoolean abort){
        try{
            while(!Thread.currentThread().isInterrupted()){
                Thread.sleep(180);
                if(disconnected.getAsBoolean()||!"RUNNING".equals(db.queryForObject(
                        "SELECT state FROM vl_media_job WHERE id=?",String.class,id))){
                    abort.set(true);return;
                }
            }
        }catch(InterruptedException done){Thread.currentThread().interrupt();}
        catch(RuntimeException failure){abort.set(true);}
    }
    public boolean dispatch(BooleanSupplier closing,BooleanSupplier disconnected){
        Work work=tx.execute(s->claim());
        if(work==null)return false;
        String id=work.batch().id();
        var abort=new AtomicBoolean();
        BooleanSupplier stop=()->abort.get()||closing.getAsBoolean()||jobs.cancelled(id);
        Thread watch=Thread.startVirtualThread(()->watch(id,disconnected,abort));
        Trial result=null;
        try{
            if(stop.getAsBoolean())throw new CancellationException();
            var scene=revisions.scene(work.entry().scene());
            int limit=work.batch().capacity();
            result=work.batch().mode().equals("LOOP")?LoopTrial.run(scene,stop,limit):VirtualReplay.run(scene,stop,limit);
            if(stop.getAsBoolean())throw new CancellationException();
            var grade=grade(work,scene,result);
            persist(work,result,grade);
        }catch(CancellationException stopped){
            abort.set(true);
        }catch(Exception failure){
            LOG.warn("合成实验异常，阶段 {}，类型 {}",result==null?"执行":"归档",failure.getClass().getSimpleName());
            if(!stop.getAsBoolean())degrade(work,result);
        }finally{
            watch.interrupt();
            // 归还同一锁连接前先结束观察。
            try{watch.join();}catch(InterruptedException done){Thread.currentThread().interrupt();abort.set(true);}
            tx.executeWithoutResult(s->complete(id,stop.getAsBoolean()));
        }
        return true;
    }
    private Assessment grade(Work work,Scene scene,Trial trial){
        Entry record=work.entry();
        Suites.Item item=work.batch().suite()==null?null:suites.get(work.batch().suite()).cases().get(record.position()-1);
        if(item!=null&&(!item.input().equals(scene.identity())||!item.rules().equals(scene.rules())))
            return new Assessment("INCOMPARABLE",null,List.of());
        TrialDiff diff=null;
        if(record.baseline()!=null){
            try{
                Stored base=runs.read(record.baseline());
                var build=base.entry().build().digest();
                if(item==null||!base.entry().fingerprint().equals(item.reference())||!build.equals(item.build()))
                    return new Assessment("INCOMPARABLE",null,List.of());
                diff=TrialDiff.between(base.scene(),base.trial(),build,scene,trial,BuildInfo.CURRENT.digest());
            }catch(Problem missing){return new Assessment("MISSING",null,trial.detail().checks());}
        }
        String previous=record.previous()==null?"":runs.one(record.previous()).outcome();
        return Assessment.grade(trial,item,diff,previous);
    }
    private void persist(Work work,Trial result,Assessment grade){
        var detail=result.detail();
        byte[] evidence=Tape.pack(detail),caller=Audio.raw(result.caller()),assistant=Audio.raw(result.assistant());
        String hash=Json.hash(evidence),summary=Json.write(detail.summary()),checks=Json.write(grade.checks()),
                diff=grade.difference()==null?null:Json.write(grade.difference());
        tx.executeWithoutResult(s->{
            if(!"RUNNING".equals(jobs.locked(work.batch().id())))throw new CancellationException();
            db.update("""
                UPDATE vl_media_run SET state='DONE',outcome=?,summary=?,checks=?,comparison=?,evidence=?,evidence_hash=?,
                    caller=?,assistant=? WHERE id=? AND state='RUNNING'
                """,grade.outcome(),summary,checks,diff,evidence,hash,caller,assistant,work.entry().id());
        });
    }
    private void degrade(Work work,Trial result){
        tx.executeWithoutResult(s->{
            if(!"RUNNING".equals(jobs.locked(work.batch().id())))return;
            db.update("""
                UPDATE vl_media_run SET state='FAILED',outcome=?,note=?,summary=?,caller=?,assistant=?
                WHERE id=? AND state='RUNNING'
                """,result==null?"FAILED":"MISSING",result==null?"实验执行异常，请核对输入并重跑":
                    "过程归档失败，缺少全程事件。已保存原轨和摘要，不能作为完整重放依据",
                    result==null?null:Json.write(result.detail().summary()),result==null?null:Audio.raw(result.caller()),
                    result==null?null:Audio.raw(result.assistant()),work.entry().id());
        });
    }
}
