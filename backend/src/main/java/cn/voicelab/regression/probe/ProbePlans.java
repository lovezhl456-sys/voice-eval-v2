package cn.voicelab.regression.probe;

import cn.voicelab.common.*;
import cn.voicelab.jobs.probe.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.jobs.probe.ProbePolicy.*;
import static cn.voicelab.common.Problem.require;

@Service
public class ProbePlans {
    public record Spec(String name,Choice choice,ProbeCalendar.Rule rule,Limits limits) {}
    public record Edit(String id,int baseRevision,Spec spec) {}
    public record Control(int revision,boolean confirmed,boolean stopCurrent) {}
    public record Plan(String id,int revision,String state,Long nextMs,String notice,Spec spec,ScheduledBinding frozen) {}
    public record View(Plan plan,ProbeCalendar.Preview preview,ProbeQueue.Usage usage,String lastResult,String blocked,
                       String lastSlot,String quota) {}
    public record Preview(ProbeCalendar.Preview slots,String blocked) {}
    private final JdbcTemplate db;
    private final ProbePolicy policy;
    private final ProbeQueue queue;
    public ProbePlans(JdbcTemplate db,ProbePolicy policy,ProbeQueue queue){this.db=db;this.policy=policy;this.queue=queue;}
    private static final String PLAN="""
        SELECT p.id,p.revision,p.state,p.next_ms,p.notice,s.spec,s.binding
        FROM vl_probe_plan p JOIN vl_probe_schedule s ON s.id=p.id AND s.revision=p.revision
        """;
    private List<Plan> query(String where,Object... args){
        return db.query(PLAN+where,(r,n)->new Plan(r.getString(1),r.getInt(2),r.getString(3),(Long)r.getObject(4),r.getString(5),
                Json.read(r.getString(6),Spec.class),Json.read(r.getString(7),ScheduledBinding.class)),args);
    }
    Plan load(String id,boolean lock){
        var rows=query("WHERE p.id=?"+(lock?" FOR UPDATE":""),id);
        if(rows.isEmpty())throw new Problem(404,"计划不存在");
        return rows.getFirst();
    }
    private Plan locked(String id,int rev){
        var p=load(id,true);
        if(p.revision()!=rev)throw new Problem(409,"计划已有 v"+p.revision()+"，请先核对新旧版本");
        require(!"TERMINATED".equals(p.state()),"计划已终止，请另建计划");
        return p;
    }
    private ProbeCalendar.ProbeQueueUsage used(String id){return used(id,false);}
    ProbeCalendar.ProbeQueueUsage used(String id,boolean committed){
        if(id==null||id.isBlank())return ProbeCalendar.ProbeQueueUsage.none();
        var counts=new HashMap<LocalDate,Integer>();
        long[] totals=new long[2];
        db.query("""
            SELECT local_day,COUNT(*),SUM(amount_micros) FROM vl_probe_intent
            WHERE plan_id=? AND state<>'RELEASED' AND (?=FALSE OR state<>'RESERVED') GROUP BY local_day
            """,r->{counts.put(r.getDate(1).toLocalDate(),r.getInt(2));totals[0]+=r.getInt(2);totals[1]+=r.getLong(3);},id,committed);
        return new ProbeCalendar.ProbeQueueUsage((int)totals[0],totals[1],counts);
    }
    static void validate(Spec s){
        require(s!=null&&s.rule()!=null&&s.limits()!=null&&s.choice()!=null,"请填写计划范围");
        Problem.label(s.name(),100,"计划名称");
        var limits=s.limits();
        require(limits.daily()>=1&&limits.daily()<=1440&&limits.total()>=1&&limits.total()<=527040,"每日上限应为 1 至 1440，累计次数应为 1 至 527040");
        require(limits.budgetMicros()>=0&&limits.budgetMicros()<=1_000_000_000_000L,"授权预留上限无效");
        require(limits.expiresMs()>0&&limits.expiresMs()<253402214400000L,"请指定授权截止时刻");
        new ProbeCalendar(s.rule());
    }
    private String reason(Choice c,String zone){
        try{policy.enabled(true);policy.bind(c,zone,false);return "";}
        catch(Problem e){return e.getMessage();}
    }
    public Preview preview(Edit edit){
        var s=edit.spec();validate(s);
        var b=policy.describe(s.choice(),s.rule().zone(),false);
        var slots=new ProbeCalendar(s.rule()).preview(System.currentTimeMillis(),s.limits(),b.choice().reserveMicros(),used(edit.id()));
        return new Preview(slots,reason(b.choice(),b.zone()));
    }
    @Transactional(readOnly=true) public List<View> list(){
        return query("ORDER BY p.modified DESC,p.id").stream().map(this::view).toList();
    }
    private View view(Plan p){
        var s=p.spec();long now=System.currentTimeMillis();
        var zone=zone(s.rule().zone());
        var stats=queue.usage(p.id(),Instant.ofEpochMilli(now).atZone(zone).toLocalDate());
        var slots=new ProbeCalendar(s.rule()).preview(now,s.limits(),s.choice().reserveMicros(),used(p.id()));
        var last=db.queryForList("""
            SELECT result FROM vl_probe_call WHERE plan_id=? ORDER BY started_ms DESC,id DESC LIMIT 1
            """,String.class,p.id());
        var slot=db.queryForList("SELECT state FROM vl_probe_trigger WHERE plan_id=? ORDER BY due_ms DESC LIMIT 1",
                String.class,p.id());
        var quota=Quota.of(s,stats.count(),stats.amount(),stats.today());
        return new View(p,slots,stats,last.isEmpty()?null:last.getFirst(),reason(s.choice(),s.rule().zone()),
                slot.isEmpty()?null:slot.getFirst(),quota.name());
    }
    @Transactional public View save(Edit edit){
        var s=edit.spec();validate(s);
        var binding=policy.describe(s.choice(),s.rule().zone(),true);
        boolean create=edit.id()==null||edit.id().isBlank();
        String id=create?UUID.randomUUID().toString():edit.id();
        int revision=create?1:edit.baseRevision()+1;
        if(create)db.update("INSERT INTO vl_probe_plan(id,revision,target_id,state) VALUES(?,1,?,'DRAFT')",id,s.choice().targetId());
        else{
            locked(id,edit.baseRevision());
            cancelFuture(id,"计划修订变更");
            db.update("""
                UPDATE vl_probe_plan SET revision=?,target_id=?,state='DRAFT',next_ms=NULL,notice='',modified=NOW(3)
                WHERE id=?
                """,revision,s.choice().targetId(),id);
        }
        db.update("INSERT INTO vl_probe_schedule(id,revision,spec,binding) VALUES(?,?,?,?)",
                id,revision,Json.write(s),Json.write(new ScheduledBinding(binding,s.limits())));
        return view(load(id,false));
    }
    @Transactional public View enable(String id,Control request){
        require(request.confirmed(),"请重新确认本修订的计划、地址、录音与授权额度");
        var p=locked(id,request.revision());
        require(!"ACTIVE".equals(p.state()),"该计划已启用");
        policy.check(p.frozen().binding(),true,true);
        var s=p.spec();long now=System.currentTimeMillis();
        var cal=new ProbeCalendar(s.rule());
        var preview=cal.preview(now,s.limits(),s.choice().reserveMicros(),used(id));
        require(!preview.next().isEmpty(),preview.notice());
        long due=preview.next().getFirst();
        String gid=UUID.randomUUID().toString();
        db.update("""
            INSERT INTO vl_probe_grant(id,plan_id,revision,grantor,from_ms,until_ms,fingerprint)
            VALUES(?,?,?,'INSTANCE_ADMIN',?,?,?)
            """,gid,id,p.revision(),now,s.limits().expiresMs(),ProbeQueue.grantHash(id,p.revision(),Json.write(s),p.frozen()));
        db.update("UPDATE vl_probe_plan SET state='ACTIVE',next_ms=?,quota_pending=FALSE,notice='',modified=NOW(3) WHERE id=?",due,id);
        return view(load(id,false));
    }
    void cancelFuture(String id,String reason){
        db.update("UPDATE vl_probe_grant SET revoked_ms=? WHERE plan_id=? AND revoked_ms IS NULL",System.currentTimeMillis(),id);
        db.update("UPDATE vl_probe_trigger SET state='SKIPPED',reason=? WHERE plan_id=? AND state='QUEUED'",reason,id);
    }
    @Transactional public View pause(String id,Control input,boolean terminate){
        locked(id,input.revision());
        String reason=terminate?"计划终止":"计划暂停";
        cancelFuture(id,reason);
        db.update("UPDATE vl_probe_plan SET state=?,notice=?,next_ms=NULL,modified=NOW(3) WHERE id=?",terminate?"TERMINATED":"PAUSED",reason,id);
        if(input.stopCurrent())db.update("""
            UPDATE vl_probe_trigger SET stop_requested=TRUE,reason='暂停并请求结束当前通话'
            WHERE plan_id=? AND state IN ('RESERVED','SENDING','RUNNING')
            """,id);
        return view(load(id,false));
    }
}
