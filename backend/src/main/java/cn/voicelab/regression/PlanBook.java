package cn.voicelab.regression;

import cn.voicelab.common.*;
import cn.voicelab.jobs.Jobs;
import cn.voicelab.regression.RegressionSpec.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import static cn.voicelab.common.Problem.require;

/** 每次修改都追加修订，旧轮次始终引用当时的定义。 */
@Service
public class PlanBook {
    public record State(int revision,String state,boolean stopOpen) {}
    public record Item(String id,int revision,String state,Long nextDue,Definition definition) {}
    private final JdbcTemplate db;
    private final RegressionSpec spec;
    private final Jobs jobs;
    private final boolean enabled;
    PlanBook(JdbcTemplate db,RegressionSpec spec,Jobs jobs,@Value("${voice.regression}") boolean enabled){
        this.db=db;this.spec=spec;this.jobs=jobs;this.enabled=enabled;
    }
    void enabled(){ require(enabled,"回归调度已关闭，现有结果仍可查阅"); }
    boolean canRun(){return enabled;}
    static void same(boolean condition){
        if(!condition)throw new Problem(409,"计划或预检范围已变化，请刷新后重新核对");
    }
    private static final String ITEM="""
        SELECT p.id,p.revision,p.state,p.next_due,v.definition FROM vl_reg_plan p
        JOIN vl_reg_version v ON v.plan_id=p.id AND v.revision=p.revision
        """;
    Item get(String id,boolean lock){
        var rows=db.query(ITEM+" WHERE p.id=?"+(lock?" FOR UPDATE":""),(rs,i)->new Item(
                rs.getString(1),rs.getInt(2),rs.getString(3),(Long)rs.getObject(4),
                Json.read(rs.getString(5),Definition.class)),id);
        if(rows.isEmpty())throw new Problem(404,"回归计划不存在");
        return rows.get(0);
    }

    public List<Map<String,Object>> list(){
        return db.queryForList("""
            SELECT p.id,p.name,p.state,p.revision,p.next_due nextDue,
             v.definition->>'$.settings.mode' mode,v.definition->>'$.settings.calendar.frequency' frequency,
             v.definition->>'$.settings.calendar.zone' zone,v.definition->>'$.settings.calendar.time' atTime,
             v.definition->>'$.settings.calendar.weekday' weekday,v.definition->>'$.total' total,
             v.definition->>'$.estimate' estimate,v.definition->>'$.baselineName' baselineName,
             JSON_LENGTH(v.definition->'$.settings.samples') samples,
             (SELECT count(*) FROM vl_reg_run r WHERE r.plan_id=p.id AND r.status IN ('WAITING','RUNNING')) openCount,
             (SELECT count(*) FROM vl_reg_run r WHERE r.plan_id=p.id) runs
            FROM vl_reg_plan p JOIN vl_reg_version v ON v.plan_id=p.id AND v.revision=p.revision
            ORDER BY (p.state='ENDED'),p.updated_ms DESC,p.id
            """);
    }

    public List<Map<String,Object>> revisions(String id){
        return db.queryForList("""
            SELECT revision,created_ms created,definition->>'$.settings.name' name,
              definition->>'$.baselineName' baselineName, definition->>'$.scope' scope,
              definition->>'$.total' total FROM vl_reg_version WHERE plan_id=? ORDER BY revision DESC
            """,id);
    }

    public Map<String,Object> source(Item plan){
        var s=plan.definition().settings();
        if(s.suiteVersion()==null||s.suite()==null||s.suite().isBlank()||
                !s.suite().matches("[0-9a-f-]{36}"))return Map.of();
        var groups=db.queryForList("SELECT version,paused,samples FROM vl_suite WHERE id=?",s.suite());
        if(groups.isEmpty())return Map.of("missing",true);
        var g=groups.get(0);
        var ids=Arrays.asList(Json.read(g.get("samples").toString(),String[].class));
        return Map.of("version",g.get("version"),"paused",g.get("paused"),
                "added",ids.stream().filter(i->!s.samples().contains(i)).count(),
                "removed",s.samples().stream().filter(i->!ids.contains(i)).count());
    }

    @Transactional
    public Item save(Save input){
        enabled();
        var created=input.id()==null||input.id().isBlank();
        String id=created?UUID.randomUUID().toString():input.id();
        if(!created){
            Item prior=get(id,true);
            same(prior.revision()==input.revision());
            require(!prior.state().equals("ENDED"),"已结束的计划只供查阅");
            require(!open(id),"请先处理未确认或未结束的轮次，再修改计划");
        }else same(input.revision()==0);
        Definition data=spec.prepare(input.settings(),true).definition();
        same(data.signature().equals(input.signature()));
        int revision=input.revision()+1;
        long now=System.currentTimeMillis();
        if(created)db.update("INSERT INTO vl_reg_plan(id,name,state,revision,created_ms,updated_ms) VALUES(?,?,'DRAFT',1,?,?)",
                id,data.settings().name(),now,now);
        else {
            db.update("UPDATE vl_reg_plan SET name=?,state='DRAFT',revision=?,next_due=NULL,updated_ms=? WHERE id=?",
                    data.settings().name(),revision,now,id);
            db.update("UPDATE vl_reg_grant SET revoked_ms=? WHERE plan_id=? AND revoked_ms IS NULL",now,id);
        }
        db.update("INSERT INTO vl_reg_version(plan_id,revision,definition,created_ms) VALUES(?,?,?,?)",
                id,revision,Json.write(data),now);
        return get(id,false);
    }
    boolean open(String id){
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM vl_reg_run WHERE plan_id=? AND status IN ('WAITING','RUNNING'))
            """,Boolean.class,id));
    }
    @Transactional
    public Item change(String id,State change){
        Item p=get(id,true);
        same(p.revision()==change.revision());
        String target=Objects.toString(change.state(),"");
        boolean active=target.equals("ACTIVE");
        require(!p.state().equals("ENDED") && (target.equals("ENDED")||
            (active&&!p.state().equals("ACTIVE"))||(target.equals("PAUSED")&&p.state().equals("ACTIVE"))),
            "当前计划不能切换至该状态");
        Long next=null;
        long now=System.currentTimeMillis();
        if(active){
            enabled();
            var s=p.definition().settings();
            same(spec.prepare(s,false).definition().signature().equals(p.definition().signature()));
            require(s.baseline()!=null||s.calendar().frequency().equals("MANUAL"),"请先采集并指定基线，再开启定时运行");
            next=s.calendar().next(now);
            require(next!=null||s.calendar().frequency().equals("MANUAL"),"计划有效期内无下一次运行");
        }
        require(!target.equals("ENDED")||change.stopOpen()||!open(id),"仍有未结束轮次，请等待结束或一并停止");
        if(!active&&change.stopOpen())stopOpen(id);
        if(target.equals("ENDED")){
            db.update("UPDATE vl_reg_run SET status='CANCELLED',notice='计划已结束' WHERE plan_id=? AND status='WAITING'",id);
            db.update("UPDATE vl_reg_grant SET revoked_ms=? WHERE plan_id=? AND revoked_ms IS NULL",now,id);
        }
        db.update("UPDATE vl_reg_plan SET state=?,next_due=?,updated_ms=? WHERE id=?",target,next,now,id);
        return get(id,false);
    }
    private void stopOpen(String plan){
        db.update("UPDATE vl_reg_run SET blocked_ms=?,notice='计划同时停止当前轮次' WHERE plan_id=? AND status='RUNNING'",
                System.currentTimeMillis(),plan);
        db.update("UPDATE vl_reg_run SET status='CANCELLED',notice='已取消确认' WHERE plan_id=? AND status='WAITING'",plan);
        for(String job:db.queryForList("""
            SELECT j.id FROM vl_reg_task t JOIN vl_job j ON j.id=t.job_id
            JOIN vl_reg_run r ON t.run_id=r.id WHERE r.plan_id=? AND r.status='RUNNING'
            AND j.status IN ('QUEUED','RUNNING','PAUSED','PAUSING') ORDER BY j.id FOR UPDATE
            """,String.class,plan))jobs.cancel(job);
    }
}
