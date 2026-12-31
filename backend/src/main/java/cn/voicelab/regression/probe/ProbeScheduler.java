package cn.voicelab.regression.probe;

import cn.voicelab.common.*;
import cn.voicelab.jobs.probe.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import java.util.*;
import static cn.voicelab.regression.probe.ProbePlans.Plan;

/** 读取并推进水位的同一事务写入时点。没有网络权限，仅能入队。 */
@Component
@ConditionalOnProperty(name="voice.worker",havingValue="true",matchIfMissing=true)
public class ProbeScheduler {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final ProbePlans plans;
    private final ProbePolicy policy;
    private final long boot=System.currentTimeMillis();
    public ProbeScheduler(JdbcTemplate db,TransactionTemplate tx,ProbePlans plans,ProbePolicy policy){
        this.db=db;this.tx=tx;this.plans=plans;this.policy=policy;
    }
    // 线路配置只在启动时读取。即使下个时点还很远，旧修订也不能继续显示为已启用。
    @org.springframework.context.event.EventListener(org.springframework.boot.context.event.ApplicationReadyEvent.class)
    public void validateDeployment(){
        var ids=db.queryForList("SELECT id FROM vl_probe_plan WHERE state='ACTIVE'",String.class);
        for(String id:ids)tx.executeWithoutResult(status->advance(id,System.currentTimeMillis()));
        db.query("SELECT id,binding FROM vl_probe_trigger WHERE kind='AT' AND state='QUEUED'",r->{
            String id=r.getString(1);
            var binding=Json.read(r.getString(2),ProbePolicy.Binding.class);
            try{policy.enabled(true);policy.check(binding,false,false);}
            catch(Problem ex){db.update("UPDATE vl_probe_trigger SET state='BLOCKED',reason=? WHERE id=? AND state='QUEUED'",
                    ex.getMessage(),id);}
        });
    }
    @Scheduled(fixedDelay=500)
    public void scan(){
        long now=System.currentTimeMillis();
        db.update("""
            UPDATE vl_probe_trigger SET state='SKIPPED',reason=IF(due_ms<?,'重启前已到期，不补拨','超过允许启动时段')
            WHERE state='QUEUED' AND (due_ms<? OR latest_ms<=?)
            """,boot,boot,now);
        var ids=db.queryForList("""
            SELECT p.id FROM vl_probe_plan p WHERE p.state='ACTIVE'
            AND (p.next_ms<=? OR p.next_ms IS NULL OR p.quota_pending=TRUE OR ?=0 OR EXISTS(
               SELECT 1 FROM vl_probe_grant g WHERE g.plan_id=p.id AND g.revoked_ms IS NULL AND g.until_ms<=?)) ORDER BY p.next_ms LIMIT 50
            """,String.class,now,policy.switches().schedule(),now);
        for(String id:ids)tx.executeWithoutResult(status->advance(id,now));
    }
    void advance(String id,long now){
        var p=plans.load(id,true);
        if(!p.state().equals("ACTIVE"))return;
        db.update("UPDATE vl_probe_plan SET quota_pending=FALSE WHERE id=? AND quota_pending=TRUE",id);
        var grants=db.queryForList("""
            SELECT id FROM vl_probe_grant WHERE plan_id=? AND revision=? AND revoked_ms IS NULL
            ORDER BY from_ms DESC LIMIT 1 FOR UPDATE
            """,String.class,id,p.revision());
        String gid=grants.isEmpty()?null:grants.getFirst();
        long cutoff=p.spec().limits().expiresMs();
        var cal=new ProbeCalendar(p.spec().rule());
        String reason=gid==null?"未取得相应拨测许可":"";
        try{policy.check(p.frozen().binding(),true,true);}catch(Problem ex){reason=ex.getMessage();}
        if(now>=cutoff)reason="计划授权已过期";
        if(!reason.isEmpty()){
            if(p.nextMs()!=null&&p.nextMs()<=now){
                var due=cal.between(p.nextMs()-1,now,cutoff);
                if(!due.isEmpty())record(p,gid,due.getFirst(),"BLOCKED",reason,now,due.size(),due.getLast().dueMs());
            }
            end(id,now>=cutoff?"EXPIRED":"REVIEW",reason);return;
        }
        // 已进入发出窗口（含待核）的意图才受终止规则约束。领取但尚未发出可能退回。
        var used=plans.used(id,true);
        var day=java.time.Instant.ofEpochMilli(now).atZone(ProbePolicy.zone(p.spec().rule().zone())).toLocalDate();
        var quota=Quota.of(p.spec(),used.count(),used.amount(),used.daily().getOrDefault(day,0));
        if(quota.exhausted()){
            end(id,"EXHAUSTED",quota.notice);
            return;
        }
        if(p.nextMs()==null){
            if(!busy(id))end(id,"FINISHED","排期已结束");
            return;
        }
        if(quota==Quota.DAILY_FULL){
            var preview=cal.preview(now,p.spec().limits(),p.spec().choice().reserveMicros(),used);
            db.update("UPDATE vl_probe_plan SET next_ms=? WHERE id=?",preview.next().isEmpty()?null:preview.next().getFirst(),id);
            return;
        }
        if(p.nextMs()>now)return;
        var due=cal.between(p.nextMs()-1,now,cutoff);
        int skipped=0;
        for(var slot:due){
            if(slot.dueMs()<boot||now>=slot.latestMs())skipped++;
            else break;
        }
        if(skipped>0)record(p,gid,due.getFirst(),"SKIPPED","停机或错过启动窗口，不补拨",now,skipped,due.get(skipped-1).dueMs());
        if(skipped<due.size()){
            var current=due.getLast();
            boolean occupied=busy(id);
            record(p,gid,current,occupied?"SKIPPED":"QUEUED",occupied?"上次拨测尚未结束":"",now,1,current.dueMs());
        }
        var next=cal.next(now,cutoff);
        db.update("UPDATE vl_probe_plan SET next_ms=? WHERE id=?",next==null?null:next.dueMs(),id);
    }
    private void end(String id,String state,String notice){
        plans.cancelFuture(id,notice);
        db.update("UPDATE vl_probe_plan SET state=?,notice=?,next_ms=NULL WHERE id=?",state,notice,id);
    }
    private boolean busy(String id){
        return !db.queryForList("""
            SELECT id FROM vl_probe_trigger WHERE plan_id=? AND state IN ('QUEUED','RESERVED','SENDING','RUNNING','ARCHIVING')
            LIMIT 1 FOR UPDATE
            """,String.class,id).isEmpty();
    }
    private void record(Plan p,String gid,ProbeCalendar.Slot slot,String state,String reason,long now,int count,long last){
        var b=p.frozen().binding();
        String kind="TIMES".equals(p.spec().rule().unit())?"TIMES":"INTERVAL";
        db.update("""
            INSERT INTO vl_probe_trigger(id,request_key,fingerprint,kind,target_id,binding,plan_id,revision,grant_id,
            due_ms,latest_ms,state,reason,created_ms,slot_count,last_due_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE id=id
            """,UUID.randomUUID().toString(),"plan:"+p.id()+":"+slot.dueMs(),
            Json.digest(List.of(p.id(),slot.dueMs(),p.revision())),kind,b.choice().targetId(),Json.write(b),
            p.id(),p.revision(),gid,slot.dueMs(),slot.latestMs(),state,reason,now,count,last);
    }
}
