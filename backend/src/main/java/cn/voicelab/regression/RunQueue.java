package cn.voicelab.regression;

import cn.voicelab.common.*;
import cn.voicelab.jobs.*;
import cn.voicelab.regression.RegressionSpec.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class RunQueue {
    public record Start(int revision,String requestId,String signature,boolean authorized,BigDecimal budget) {}
    public record Version(int revision,String target) {}
    public record Confirmation(String signature,boolean authorized,BigDecimal budget) {}
    public record Ticket(String id,String status) {}
    private final JdbcTemplate db;
    private final PlanBook book;
    private final RegressionSpec spec;
    private final Permits permits;
    private final Jobs jobs;
    RunQueue(JdbcTemplate db,PlanBook book,RegressionSpec spec,Permits permits,Jobs jobs){
        this.db=db;this.book=book;this.spec=spec;this.permits=permits;this.jobs=jobs;
    }
    private Ticket previous(String id,String key,String signature){
        return db.query("""
            SELECT id,status,spec->>'$.signature' signature FROM vl_reg_run WHERE plan_id=? AND event_key=?
            """,(rs,n)->{
                if(signature!=null)PlanBook.same(signature.equals(rs.getString(3)));
                return new Ticket(rs.getString(1),rs.getString(2));
            },id,key).stream().findFirst().orElse(null);
    }
    public Ticket lookup(String id,String request){
        require(request!=null&&request.matches("[A-Za-z0-9_-]{12,80}"),"请提供提交编号");
        var found=previous(id,"manual-"+request,null);
        if(found==null)throw new Problem(404,"未找到已提交的轮次");
        return found;
    }
    private Ticket record(PlanBook.Item plan,String origin,String key,Long due,String state,String message,Definition data){
        String run=UUID.randomUUID().toString();
        db.update("""
            INSERT INTO vl_reg_run(id,plan_id,revision,event_key,origin,created_ms,due_ms,status,notice,spec)
            VALUES(?,?,?,?,?,?,?,?,?,?)
            """,run,plan.id(),plan.revision(),key,origin,System.currentTimeMillis(),due,state,
                message.substring(0,Math.min(message.length(),390)),Json.write(data));
        return new Ticket(run,state);
    }
    private Prepared refresh(Definition stored){
        var fresh=spec.prepare(stored.settings(),false);
        PlanBook.same(stored.signature().equals(fresh.definition().signature()));
        return fresh;
    }
    private Ticket submit(String run,Prepared prepared,String grant){
        // 入口已在同一事务内核实管理员的本次确认或受限授权。复用原提交校验及逐任务授权记录。
        int seq=0;
        for(var p:prepared.jobs()){
            var submission=new Plan.Submit(p.input(),p.signature(),p.external(),p.estimate(),"reg-"+run+"-"+seq);
            var ticket=jobs.submit(submission,true);
            db.update("INSERT INTO vl_reg_task(job_id,run_id,seq) VALUES(?,?,?)",ticket.jobId(),run,seq++);
        }
        db.update("""
            UPDATE vl_reg_run SET status='RUNNING',notice='',grant_id=?,confirmed_ms=? WHERE id=?
            """,grant,System.currentTimeMillis(),run);
        return new Ticket(run,"RUNNING");
    }
    private void authorization(Definition data,boolean confirmed,BigDecimal budget){
        if(data.external())require(confirmed&&Permits.currency(budget)&&budget.compareTo(data.estimate())>=0
                &&budget.compareTo(BigDecimal.valueOf(10000))<=0,"请明确确认本轮发送范围与预算上限");
    }

    @Transactional
    public Ticket start(String id,Start request){
        book.enabled();
        require(request.requestId()!=null&&request.requestId().matches("[A-Za-z0-9_-]{12,80}"),"请提供唯一提交编号");
        var p=book.get(id,true);
        var key="manual-"+request.requestId();
        Ticket prior=previous(id,key,request.signature());
        if(prior!=null)return prior;
        PlanBook.same(p.revision()==request.revision()&&p.definition().signature().equals(request.signature()));
        require(Set.of("DRAFT","ACTIVE").contains(p.state()),"请先恢复计划");
        require(!book.open(id),"上一轮尚未结束或仍待确认");
        Prepared fresh=refresh(p.definition());
        authorization(fresh.definition(),request.authorized(),request.budget());
        return submit(record(p,"MANUAL",key,null,"RUNNING","",fresh.definition()).id(),fresh,null);
    }

    public Preview previewVersion(String id,Version body){
        var p=book.get(id,false);
        PlanBook.same(p.revision()==body.revision());
        require(p.state().equals("ACTIVE")&&p.definition().settings().baseline()!=null&&body.target()!=null,
                "请先选择启用的计划和候选");
        return new Preview(spec.prepare(p.definition().settings().forVersion(body.target()),false).definition(),List.of());
    }

    @Transactional
    public Ticket join(String id,Version body){
        book.enabled();
        var p=book.get(id,true);
        require(body.target()!=null&&body.target().matches("[a-f0-9-]{36}"),"请指定新版本");
        var key="version-"+body.target();
        Ticket prior=previous(id,key,null);
        if(prior!=null)return prior;
        PlanBook.same(p.revision()==body.revision());
        var s=p.definition().settings();
        require(p.state().equals("ACTIVE")&&s.baseline()!=null,"请先指定基线并启用计划");
        require(!book.open(id),"上一轮尚未结束，请稍后再加入该版本");
        var fresh=spec.prepare(s.forVersion(body.target()),false);
        var r=record(p,"VERSION",key,null,"WAITING","新版本需单独确认发送范围和预算",fresh.definition());
        return fresh.definition().external()?r:submit(r.id(),fresh,null);
    }

    @Transactional
    public Ticket confirm(String id,Confirmation approval){
        book.enabled();
        var plan=book.get(planId(id),true);
        var row=db.queryForMap("SELECT status,revision,spec FROM vl_reg_run WHERE id=? FOR UPDATE",id);
        var stored=Json.read(row.get("spec").toString(),Definition.class);
        PlanBook.same(stored.signature().equals(approval.signature()));
        if(!row.get("status").equals("WAITING")){
            require(row.get("status").equals("RUNNING")||row.get("status").equals("FINISHED"),"该轮已经结束或无法确认");
            return new Ticket(id,row.get("status").toString());
        }
        PlanBook.same((int)row.get("revision")==plan.revision()&&plan.state().equals("ACTIVE"));
        authorization(stored,approval.authorized(),approval.budget());
        return submit(id,refresh(stored),null);
    }
    private String planId(String id){
        return db.queryForList("SELECT plan_id FROM vl_reg_run WHERE id=?",String.class,id).stream()
                .findFirst().orElseThrow(()->new Problem(404,"找不到对应轮次"));
    }
    @Transactional
    public void cancel(String id){
        book.get(planId(id),true);
        require(db.update("UPDATE vl_reg_run SET status='CANCELLED',notice='已取消发送' WHERE id=? AND status='WAITING'",id)==1,
                "只能取消待确认轮次，请在任务列表停止已提交的任务");
    }

    @Transactional
    public void due(String id,long now,long started){
        if(!book.canRun())return;
        var p=book.get(id,true);
        Long due=p.nextDue();
        if(!p.state().equals("ACTIVE")||due==null||due>now)return;
        var key="calendar-"+due;
        var d=p.definition();
        var rule=d.settings().calendar();
        Long next=rule.next(now);
        db.update("UPDATE vl_reg_plan SET next_due=? WHERE id=?",next,id);
        if(previous(id,key,null)!=null)return;
        if(due<started||now-due>90000L||(rule.until()!=null&&rule.until()<now)){
            record(p,"TIMER",key,due,"SKIPPED","已错过，未追补停机或超时期间的排期",d);return;
        }
        if(book.open(id)){
            record(p,"TIMER",key,due,"SKIPPED","上一轮未结束或待确认，本次已跳过",d);return;
        }
        Prepared fresh;
        try{fresh=refresh(d);}
        catch(Problem error){
            record(p,"TIMER",key,due,"BLOCKED",error.getMessage(),d);return;
        }
        String grant=d.external()?permits.reserve(id,p.revision(),d,now):null;
        if(d.external()&&grant==null){
            record(p,"TIMER",key,due,"WAITING","无有效周期授权或额度不足，需逐批确认，未发出录音",d);return;
        }
        var run=record(p,"TIMER",key,due,"RUNNING","",d);
        submit(run.id(),fresh,grant);
    }
}
