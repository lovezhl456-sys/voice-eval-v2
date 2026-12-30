package cn.voicelab.jobs;

import cn.voicelab.answers.AnswerTasks;
import cn.voicelab.answers.inspection.InspectionTasks;
import cn.voicelab.audio.*;
import cn.voicelab.lab.LabQueue;
import cn.voicelab.jobs.probe.ProbeWorker;
import cn.voicelab.replay.store.MediaWorker;
import cn.voicelab.labeling.LabelRunner;
import cn.voicelab.common.*;
import cn.voicelab.evaluation.*;
import cn.voicelab.library.Library;
import cn.voicelab.systems.Targets;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import java.sql.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.slf4j.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@ConditionalOnProperty(name="voice.worker",havingValue="true",matchIfMissing=true)
public class Dispatcher {
    private static final Logger LOG=LoggerFactory.getLogger(Dispatcher.class);
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final Library library;
    private final Targets targets;
    private final AudioStore audio;
    private final BatchControl batches;
    private final Playback playback;
    private final RunPermission permission;
    private final LabQueue lab;
    private final LabelRunner labeling;
    private final AnswerTasks answers;
    private final InspectionTasks inspections;
    private final MediaWorker media;
    private final ProbeWorker probes;
    private volatile boolean closing;

    public Dispatcher(JdbcTemplate db,TransactionTemplate tx,Library library,Targets targets,AudioStore audio,
                      BatchControl batches,Playback playback,LabQueue lab,RunPermission permission,LabelRunner labeling,AnswerTasks answers,InspectionTasks inspections,MediaWorker media,ProbeWorker probes){
        this.probes=probes;
        this.media=media;
        this.inspections=inspections;
        this.answers=answers;
        this.labeling=labeling;
        this.permission=permission;
        this.lab=lab;
        this.db=db;this.tx=tx;this.library=library;this.targets=targets;this.audio=audio;
        this.batches=batches;this.playback=playback;
    }

    @EventListener(ContextClosedEvent.class) void close() {closing=true;}

    // 一套实例共享相同的本机音频资源和 SIP 端口。锁随 MySQL 连接释放，无需长事务锁表。
    @Scheduled(fixedDelay=350)
    public void dispatch(){
        // 批量预标不必每条都等下一次轮询。每次重新借连接、争锁、检查媒体任务的优先级。
        for(int n=0;n<48&&!closing;n++){
            if(!Boolean.TRUE.equals(db.execute((ConnectionCallback<Boolean>)this::next)))return;
        }
    }

    private boolean next(Connection c)throws SQLException{
        String name="voice-v9-"+c.getCatalog();
        if(!lock(c,"SELECT GET_LOCK(?,0)",name))return false;
        try {
            recover();
            labeling.recover();
            answers.recover();
            inspections.recover();
            if(!closing&&probes.dispatch(()->{
                if(closing)return true;
                try{return !c.isValid(1);}catch(SQLException ex){return true;}
            }))return true;
            if(lab.dispatch(new BooleanSupplier(){
                long check;
                public boolean getAsBoolean(){
                    if(closing)return true;
                    if(System.nanoTime()-check<200000000L)return false;
                    check=System.nanoTime();
                    try{return !c.isValid(1);}catch(SQLException ex){return true;}
                }
            }))return false;
            String id=tx.execute(s->{
                var waiting=db.queryForList("""
                    SELECT id FROM vl_job WHERE status='QUEUED'
                    ORDER BY created,id LIMIT 1 FOR UPDATE SKIP LOCKED
                    """,String.class);
                if(waiting.isEmpty()) return null;
                String next=waiting.get(0);
                db.update("UPDATE vl_job SET status='RUNNING',started=COALESCE(started,NOW(3)),notice='' WHERE id=?",next);
                return next;
            });
            if(id!=null) execute(id,c);
            else if(!closing){
                if(media.dispatch(()->closing,()->{
                    try{return !c.isValid(1);}catch(SQLException ex){return true;}
                }))return true;
                if(labeling.dispatch(()->closing))return true;
                BooleanSupplier stop=()->{
                    if(closing)return true;
                    try{return !c.isValid(1);}catch(SQLException ex){return true;}
                };
                return !closing&&(answers.dispatch(stop)||inspections.dispatch(stop));
            }
        } finally {release(c,name);}
        return false;
    }

    private void release(Connection c,String name)throws SQLException{
        // 连接池代理可能仍然打开，直到下一次查询才报告底层断连。只处理连接异常，保留其他 SQL 错误。
        try{
            if(!c.isClosed()){
                lock(c,"SELECT RELEASE_LOCK(?)",name);
                return;
            }
        }catch(SQLException e){
            if(e.getSQLState()==null||!e.getSQLState().startsWith("08"))throw e;
        }
        LOG.warn("媒体执行锁连接已关闭");
    }

    private boolean lock(Connection c,String sql,String name)throws SQLException{
        try(var p=c.prepareStatement(sql)){
            p.setString(1,name);
            try(var rs=p.executeQuery()){return rs.next() && rs.getInt(1)==1;}
        }
    }

    private void recover(){
        var ids=db.queryForList("SELECT id FROM vl_job WHERE status IN ('RUNNING','STOPPING','PAUSING')",String.class);
        for(String id:ids)finish(id,"INTERRUPTED","服务中断，已保存完成项。请核对后再复测未完成项");
    }

    private boolean stopping(String id) {
        return closing || !Set.of("RUNNING","PAUSING").contains(db.queryForObject("SELECT status FROM vl_job WHERE id=?",String.class,id));
    }

    private final class StopSignal implements BooleanSupplier {
        private final String id;
        private final Connection lock;
        private long check;
        private boolean stop;
        private volatile boolean lostLock;
        StopSignal(String id,Connection lock){this.id=id;this.lock=lock;}
        public synchronized boolean getAsBoolean() {
            if(stop || closing || Thread.currentThread().isInterrupted())return true;
            long now=System.nanoTime();
            if(now-check>200_000_000L){
                check=now;
                try {lostLock=!lock.isValid(1);}
                catch(SQLException e){lostLock=true;}
                stop=lostLock || stopping(id);
            }
            return stop;
        }
    }

    private record Item(String id,String sample,String target) {}
    private void execute(String id,Connection lock){
        var stop=new StopSignal(id,lock);
        try {
            Plan plan=batches.validated(id);
            var rows=db.query("""
                SELECT id,sample_id,target_id FROM vl_run WHERE job_id=? AND status='QUEUED' ORDER BY ordinal_no
                """,(r,n)->new Item(r.getString(1),r.getString(2),r.getString(3)),id);
            // 重新排队不能绕过连续两通失败的保护。
            var last=db.queryForList("""
                SELECT status FROM vl_run WHERE job_id=? AND reused_id IS NULL AND status IN ('DONE','FAILED')
                ORDER BY ordinal_no DESC LIMIT 1
                """,String.class,id);
            int consecutive=last.contains("FAILED")?1:0;
            var verifiedTargets=new HashSet<String>();
            for(var row:rows) {
                if(stop.getAsBoolean())throw new CancellationException();
                // 计划创建后权重也可能变化。在领取本题、读取客户录音之前核对已登记的处理器。
                if(verifiedTargets.add(row.target())){
                    var initial=targets.get(row.target());
                    if(initial.localAsr()){
                        targets.check(initial);
                        targets.probeLocal(initial);
                        if(stop.getAsBoolean())throw new CancellationException();
                    }
                }
                if(!claimCall(id,row.id()))return;
                // 探测或排队期间系统可能已被停用，按领取后的最新状态执行。
                var target=targets.get(row.target());
                targets.check(target);
                Recording run=playback.run(library.get(row.sample()),target,plan.mode(),plan.rules(),stop,
                        notice->beforeMedia(id,row.id(),notice),id,row!=rows.getLast());
                if(stop.getAsBoolean() || stopping(id))throw new CancellationException();
                save(row.id(),run);
                if(run.observation().verdict().equals("ERROR")) {
                    consecutive++;
                    if((target.external()||target.localAsr()) && consecutive>=2 && row!=rows.getLast()){
                        finish(id,"INTERRUPTED","连续两通失败，已停止新增请求。请检查线路后再继续");
                        return;
                    }
                }else consecutive=0;
            }
            int missing=db.queryForObject("SELECT COUNT(*) FROM vl_run WHERE job_id=? AND status<>'DONE'",
                    Integer.class,id);
            finish(id,missing==0?"COMPLETED":missing==plan.steps().size()?"FAILED":"PARTIAL",
                    missing==0?"":missing+" 通未完成，包括未选择补跑的记录");
        }catch(PausedBeforeMedia paused){
            // 预检期间未建立新会话。当前项已放回原计划，只有显式继续才会再次领取。
            return;
        }catch(CancellationException ex){
            finish(id,"INTERRUPTED",stop.lostLock
                    ?"数据库连接中断，无法继续持有执行锁。已保留完成项，请核对后只补未完成项"
                    :"执行已中断，未自动重拨");
        }catch(Exception e){
            LOG.warn("评测中断，异常类型 {}", e.getClass().getSimpleName());
            finish(id,"INTERRUPTED",Problem.reason(e));
        }
    }

    // 领下一通和请求暂停按同一个任务行加锁。媒体执行不持有事务。
    private static final class PausedBeforeMedia extends CancellationException {}
    private void beforeMedia(String job,String run,String notice){
        // 空闲检查期间只锁任务行片刻，不能把等待时间包进数据库事务。
        boolean paused=Boolean.TRUE.equals(tx.execute(s->{
            if(notice.isEmpty())permission.check(job);
            var state=db.queryForObject("SELECT status FROM vl_job WHERE id=? FOR UPDATE",String.class,job);
            if("PAUSING".equals(state)){
                if(db.update("""
                    UPDATE vl_run SET status='QUEUED',started_at=NULL
                    WHERE id=? AND job_id=? AND status='RUNNING' AND result IS NULL
                    """,run,job)!=1)throw new CancellationException();
                db.update("UPDATE vl_job SET status='PAUSED',notice='已在本机模型等待期间暂停，本题尚未发送' WHERE id=?",job);
                return true;
            }
            if(!"RUNNING".equals(state)||closing)throw new CancellationException();
            db.update("UPDATE vl_job SET notice=? WHERE id=?",notice,job);
            return false;
        }));
        if(paused)throw new PausedBeforeMedia();
    }

    private boolean claimCall(String job,String run){
        return Boolean.TRUE.equals(tx.execute(s->{
            permission.check(job);
            String state=db.queryForObject("SELECT status FROM vl_job WHERE id=? FOR UPDATE",String.class,job);
            if("PAUSING".equals(state)){
                db.update("UPDATE vl_job SET status='PAUSED',notice='已暂停，继续时将从下一通开始' WHERE id=?",job);
                return false;
            }
            if(!"RUNNING".equals(state)||closing||
                    db.update("UPDATE vl_run SET started_at=NOW(3),status='RUNNING' WHERE id=? AND status='QUEUED'",run)!=1)
                throw new CancellationException();
            return true;
        }));
    }

    private void save(String id,Recording run){
        tx.executeWithoutResult(s->{
            String caller=audio.save(run.caller()), assistant=audio.save(run.assistant());
            String mix=audio.save(Audio.mix(run.caller(),run.assistant()));
            String state=run.observation().verdict().equals("ERROR")?"FAILED":"DONE";
            db.update("""
                UPDATE vl_run SET finished_at=NOW(3),status=?,result=?,caller=?,assistant=?,mixed=?
                WHERE id=? AND status='RUNNING'
                """,state,Json.write(run.observation()),caller,assistant,mix,id);
        });
    }

    private void finish(String id,String state,String notice){
        tx.executeWithoutResult(s->{
            db.update("""
                UPDATE vl_job SET notice=IF(status='STOPPING','已停止，完成的通话仍可查看',?),
                ended=NOW(3),status=IF(status='STOPPING','CANCELLED',?)
                WHERE id=? AND status IN ('RUNNING','STOPPING','PAUSING')
                """,notice,state,id);
            db.update("""
                UPDATE vl_run SET status='CANCELLED' WHERE job_id=? AND status IN ('QUEUED','RUNNING')
                """,id);
        });
    }
}
