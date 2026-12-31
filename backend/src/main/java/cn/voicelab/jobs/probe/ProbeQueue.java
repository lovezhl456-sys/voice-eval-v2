package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.jobs.probe.ProbePolicy.*;
import static cn.voicelab.common.Problem.require;

/** 领取、预留与最终放行均使用短事务。在这些事务返回之后才能创建网络副作用。 */
@Repository
public class ProbeQueue {
    private final JdbcTemplate db;
    private final ProbePolicy policy;
    private final String owner=UUID.randomUUID().toString();
    private final long bootMs=System.currentTimeMillis();
    public ProbeQueue(JdbcTemplate db,ProbePolicy policy){this.db=db;this.policy=policy;}
    public record Work(String requestId,String kind,String planId,Integer revision,String grantId,Binding binding,
                       long due,long latest,String intentId,String callId) {}
    public record Usage(int count,int today,long amount) {}
    public Usage usage(String id,LocalDate day){
        return db.queryForObject("""
            SELECT COUNT(*),COALESCE(SUM(local_day=?),0),COALESCE(SUM(amount_micros),0)
            FROM vl_probe_intent WHERE plan_id=? AND state<>'RELEASED'
            """,(r,n)->new Usage(r.getInt(1),r.getInt(2),r.getLong(3)),day,id);
    }
    private void authorized(Work w,long now,boolean finalCheck){
        boolean plan=w.planId()!=null;
        if(!"NOW".equals(w.kind()))policy.enabled(true);
        policy.check(w.binding(),plan,true);
        require(now>=w.due()&&now<w.latest(),"已超出允许启动时段");
        if(!plan)return;
        record Permit(String digest,String raw,String spec,long expires){}
        var checks=db.query("""
            SELECT g.fingerprint,s.binding,s.spec,g.until_ms FROM vl_probe_plan p
            JOIN vl_probe_schedule s ON s.id=p.id AND s.revision=p.revision
            JOIN vl_probe_grant g ON g.plan_id=p.id AND g.revision=p.revision
            WHERE p.id=? AND p.revision=? AND p.state='ACTIVE' AND g.id=?
            AND g.revoked_ms IS NULL AND g.from_ms<=? AND g.until_ms>? FOR UPDATE
            """,(r,n)->new Permit(r.getString(1),r.getString(2),r.getString(3),r.getLong(4)),
                w.planId(),w.revision(),w.grantId(),w.due(),now);
        require(checks.size()==1,"计划已暂停、变更或授权失效");
        var permit=checks.getFirst();
        var schedule=Json.read(permit.raw(),ScheduledBinding.class);
        var cap=schedule.limits();
        require(schedule.binding().equals(w.binding())&&cap.expiresMs()==permit.expires()&&
                permit.digest().equals(grantHash(w.planId(),w.revision(),permit.spec(),schedule)),"计划许可与执行修订不一致");
        var day=Instant.ofEpochMilli(now).atZone(zone(w.binding().zone())).toLocalDate();
        var used=usage(w.planId(),day);
        int increment=finalCheck?0:1;
        require(used.count()+increment<=cap.total()&&used.today()+increment<=cap.daily(),"计划今日或累计额度已用完");
        require(used.amount()+increment*w.binding().choice().reserveMicros()<=cap.budgetMicros(),"计划预留上限不足");
    }
    public static String grantHash(String id,int rev,String spec,ScheduledBinding bound){
        return Json.digest(List.of(id,rev,spec,bound));
    }
    @Transactional public Work claim(){
        long now=System.currentTimeMillis();
        var rows=db.query("""
            SELECT id,kind,plan_id,revision,grant_id,binding,due_ms,latest_ms FROM vl_probe_trigger
            WHERE state='QUEUED' AND due_ms<=? ORDER BY due_ms,id LIMIT 1 FOR UPDATE SKIP LOCKED
            """,(r,n)->new Work(r.getString(1),r.getString(2),r.getString(3),(Integer)r.getObject(4),r.getString(5),
                Json.read(r.getString(6),Binding.class),r.getLong(7),r.getLong(8),UUID.randomUUID().toString(),
                UUID.randomUUID().toString()),now);
        if(rows.isEmpty())return null;
        var w=rows.getFirst();
        if(w.due()<bootMs||now>=w.latest()){
            skip(w.requestId(),w.due()<bootMs?"重启前已到期，不补拨":"媒体资源占用超过时限");return null;
        }
        try{authorized(w,now,false);}
        catch(Problem ex){
            db.update("UPDATE vl_probe_trigger SET state='BLOCKED',reason=? WHERE id=?",ex.getMessage(),w.requestId());
            return null;
        }
        var day=Instant.ofEpochMilli(now).atZone(zone(w.binding().zone())).toLocalDate();
        db.update("""
            INSERT INTO vl_probe_intent(id,request_id,owner_id,plan_id,local_day,amount_micros,state,created_ms)
            VALUES(?,?,?,?,?,?,'RESERVED',?)
            """,w.intentId(),w.requestId(),owner,w.planId(),day,w.binding().choice().reserveMicros(),now);
        db.update("UPDATE vl_probe_trigger SET state='RESERVED' WHERE id=?",w.requestId());
        return w;
    }
    void skip(String id,String reason){
        db.update("UPDATE vl_probe_trigger SET state='SKIPPED',reason=? WHERE id=? AND state='QUEUED'",reason,id);
    }
    @Transactional public void sendRight(Work w){
        var flags=db.queryForList("""
            SELECT t.stop_requested FROM vl_probe_trigger t JOIN vl_probe_intent i ON i.request_id=t.id
            WHERE t.id=? AND t.state='RESERVED' AND i.owner_id=? AND i.state='RESERVED' FOR UPDATE
            """,Boolean.class,w.requestId(),owner);
        require(flags.size()==1&&!flags.getFirst(),"已撤销或失去媒体执行权");
        long now=System.currentTimeMillis();
        var b=w.binding();
        var local=Instant.ofEpochMilli(now).atZone(zone(b.zone())).toLocalDate();
        db.update("UPDATE vl_probe_intent SET local_day=? WHERE id=?",local,w.intentId());
        authorized(w,now,true);
        require(System.currentTimeMillis()<w.latest(),"最终检查超过启动期限");
        db.update("UPDATE vl_probe_trigger SET state='SENDING' WHERE id=?",w.requestId());
        db.update("UPDATE vl_probe_intent SET state='SENDING',sending_ms=? WHERE id=?",now,w.intentId());
        if(w.planId()!=null)db.update("UPDATE vl_probe_plan SET quota_pending=TRUE WHERE id=?",w.planId());
        var a=b.route().target();var c=b.choice();
        db.update("""
          INSERT INTO vl_probe_call(id,request_id,intent_id,plan_id,source_id,kind,target_id,target_rev,target_name,
            ip,port,extension,uri,flow_id,flow_rev,title,codec,due_ms,started_ms,total,updated_ms)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          """,w.callId(),w.requestId(),w.intentId(),w.planId(),c.sourceCallId(),w.kind(),a.id(),a.revision(),a.name(),
                a.ip(),a.port(),a.extension(),a.uri(),c.flowId(),c.flowRevision(),b.title(),a.codec(),w.due(),now,b.frames(),now);
        ProbeChanges.advance(db);
    }
    public boolean stopped(Work w){
        return !Boolean.FALSE.equals(db.queryForObject("""
            SELECT stop_requested OR state NOT IN ('RESERVED','SENDING','RUNNING') FROM vl_probe_trigger WHERE id=?
            """,Boolean.class,w.requestId()));
    }
    @Transactional public void release(Work w,String reason){
        if(db.update("""
            UPDATE vl_probe_intent SET state='RELEASED' WHERE id=? AND owner_id=? AND state='RESERVED'
            """,w.intentId(),owner)==1)
            db.update("""
                UPDATE vl_probe_trigger SET state=IF(stop_requested,'CANCELLED','BLOCKED'),reason=?
                WHERE id=? AND state='RESERVED'
                """,reason,w.requestId());
    }
    // 仅在拿到实例媒体锁后恢复。明确未进入发送窗口的预留才能退回。
    @Transactional public void recover(){
        var orphaned=db.queryForList("""
            SELECT id FROM vl_probe_trigger WHERE state IN ('RESERVED','SENDING','RUNNING','ARCHIVING') FOR UPDATE
            """,String.class);
        for(String request:orphaned){
            boolean reserved=db.update("UPDATE vl_probe_intent SET state='RELEASED' WHERE request_id=? AND state='RESERVED'",request)==1;
            if(reserved){
                db.update("UPDATE vl_probe_trigger SET state='SKIPPED',reason='执行中断，确认未发出' WHERE id=?",request);
                continue;
            }
            long now=System.currentTimeMillis();
            db.update("""
                UPDATE vl_probe_call SET result=IF(dial_ms IS NULL,'UNKNOWN','INTERRUPTED'),ended_ms=?,
                delivery=IF(sent>0,'PARTIAL','UNKNOWN'),notice='进程中断，未自动重拨',updated_ms=?
                WHERE request_id=? AND ended_ms IS NULL
                """,now,now,request);
            db.update("""
                UPDATE vl_probe_intent SET state=IF(dial_ms IS NULL,'UNKNOWN','SENT') WHERE request_id=?
                """,request);
            db.update("""
                UPDATE vl_probe_trigger t JOIN vl_probe_call c ON c.request_id=t.id
                SET t.state=IF(c.dial_ms IS NULL,'UNKNOWN','DONE'),t.reason='中断或归档未完成，不自动重拨',
                    c.recording=IF(c.recording='PENDING',IF(EXISTS(SELECT 1 FROM vl_probe_track tr WHERE tr.call_id=c.id),
                    'PARTIAL','FAILED'),c.recording) WHERE t.id=?
                """,request);
            ProbeChanges.advance(db);
        }
    }
}
