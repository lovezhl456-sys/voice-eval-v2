package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import cn.voicelab.systems.probe.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.jobs.probe.ProbePolicy.*;
import static cn.voicelab.common.Problem.require;

@Service
public class ProbeRequests {
    private final JdbcTemplate db;
    private final ProbePolicy policy;
    private final ProbeRoutes routes;
    public ProbeRequests(JdbcTemplate db,ProbePolicy policy,ProbeRoutes routes){this.db=db;this.policy=policy;this.routes=routes;}
    public record Order(Choice choice,String kind,Long dueMs,String zone) {}
    public record Preflight(String ref,long expiresMs,Binding binding,List<String> changes) {}
    public record Confirm(String requestKey,String ref,Order order,boolean confirmed) {}
    public record Ticket(String requestId,String state,String reason,String callId,String kind,long dueMs,
                         long latestMs,boolean stopRequested,String name,String uri,String flow,int revision,String planId) {}

    @Transactional public OutboundRoute.Address saveTarget(String id,OutboundRoute.Fields fields){
        var address=routes.save(id,fields);
        if(id!=null){
            long now=System.currentTimeMillis();
            db.update("""
                UPDATE vl_probe_grant g JOIN vl_probe_plan p ON p.id=g.plan_id SET g.revoked_ms=?
                WHERE p.target_id=? AND g.revoked_ms IS NULL
                """,now,id);
            db.update("""
                UPDATE vl_probe_plan SET state='REVIEW',next_ms=NULL,notice='地址待确认'
                WHERE target_id=? AND state NOT IN ('TERMINATED','FINISHED','EXHAUSTED')
                """,id);
            db.update("""
                UPDATE vl_probe_trigger SET state='BLOCKED',reason='地址已变更，请重新预检'
                WHERE target_id=? AND state='QUEUED'
                """,id);
        }
        return address;
    }
    private List<String> differences(Binding b){
        var id=b.choice().sourceCallId();
        if(id==null||id.isBlank())return List.of();
        var rows=db.query("""
            SELECT t.binding FROM vl_probe_call c JOIN vl_probe_trigger t ON t.id=c.request_id WHERE c.id=?
            """,(r,n)->Json.read(r.getString(1),Binding.class),id);
        require(!rows.isEmpty(),"复测来源不存在");
        var original=rows.getFirst();
        var before=original.route().target();
        var after=b.route().target();
        var changes=new ArrayList<String>();
        if(!before.equals(after))changes.add("目标 "+before.uri()+" v"+before.revision()+" → "+after.uri()+" v"+after.revision());
        if(!before.codec().equals(after.codec()))changes.add("编码 "+before.codec()+" → "+after.codec());
        if(!original.route().lineRevision().equals(b.route().lineRevision()))
            changes.add("出局线路 "+original.route().line().name()+" → "+b.route().line().name());
        if(!before.mediaIp().equals(after.mediaIp()))changes.add("媒体 IP "+before.mediaIp()+" → "+after.mediaIp());
        if(!original.pcmHash().equals(b.pcmHash())||!original.rulesHash().equals(b.rulesHash())||
                !original.choice().flowId().equals(b.choice().flowId())||original.choice().flowRevision()!=b.choice().flowRevision())
            changes.add("流程或观察规则变更");
        if(!original.choice().reserveMicros().equals(b.choice().reserveMicros()))changes.add("费用预留变更");
        if(!original.choice().purpose().equals(b.choice().purpose()))changes.add("录音用途变更");
        return changes;
    }
    private Binding verify(Order order,long now,boolean lock){
        require(order!=null&&("NOW".equals(order.kind())||"AT".equals(order.kind())),"请选择立即或指定时刻");
        boolean at="AT".equals(order.kind());
        require(at?order.dueMs()!=null&&order.dueMs()>now&&order.dueMs()-now<=366L*86400000:order.dueMs()==null,
                "指定时刻须在未来 366 天内，立即拨出不能另填时点");
        policy.enabled(false);
        if(at)policy.enabled(true);
        return policy.bind(order.choice(),order.zone(),lock);
    }
    @Transactional public Preflight preview(Order order){
        long now=System.currentTimeMillis();
        var b=verify(order,now,false);
        var changes=differences(b);
        String ref=UUID.randomUUID().toString();
        db.update("DELETE FROM vl_probe_confirmation WHERE expires_ms<?",now-86400000L);
        db.update("INSERT INTO vl_probe_confirmation(ref,fingerprint,expires_ms) VALUES(?,?,?)",
                ref,Json.digest(List.of(order,b)),now+180000);
        return new Preflight(ref,now+180000,b,changes);
    }
    @Transactional public Ticket submit(Confirm input){
        require(input.confirmed(),"请确认地址、版本、费用和录音授权");
        String key=input.requestKey();
        require(key!=null&&key.matches("[A-Za-z0-9_-]{12,80}"),"请提供独立请求号");
        String fingerprint=Json.digest(input);
        // 先锁同一预检依据。响应丢失重传只读取已受理任务，不能重新消费。
        var proof=db.query("SELECT fingerprint,expires_ms,used_by FROM vl_probe_confirmation WHERE ref=? FOR UPDATE",
                (r,n)->new Proof(r.getString(1),r.getLong(2),r.getString(3)),input.ref());
        var previous=db.query("SELECT id,fingerprint FROM vl_probe_trigger WHERE request_key=?",
                (r,n)->Map.entry(r.getString(1),r.getString(2)),key);
        if(!previous.isEmpty()){
            if(!fingerprint.equals(previous.getFirst().getValue()))throw new Problem(409,"该请求号已用于其他内容");
            return get(previous.getFirst().getKey());
        }
        long now=System.currentTimeMillis();
        if(proof.isEmpty()||proof.getFirst().expires()<=now)throw new Problem(409,"预检已过期，请重新确认");
        if(proof.getFirst().used()!=null)throw new Problem(409,"该预检已受理，请查询原请求");
        var order=input.order();
        var b=verify(order,now,true);
        if(!proof.getFirst().hash().equals(Json.digest(List.of(order,b))))throw new Problem(409,"提交与预检内容不一致");
        differences(b);
        long due=order.dueMs()==null?now:order.dueMs();
        String id=UUID.randomUUID().toString();
        db.update("UPDATE vl_probe_confirmation SET used_by=? WHERE ref=?",id,input.ref());
        db.update("""
            INSERT INTO vl_probe_trigger(id,request_key,fingerprint,kind,target_id,binding,due_ms,latest_ms,state,created_ms)
            VALUES(?,?,?,?,?,?,?,?,'QUEUED',?) ON DUPLICATE KEY UPDATE id=id
            """,id,key,fingerprint,order.kind(),b.choice().targetId(),Json.write(b),due,due+30000,now);
        String accepted=db.queryForObject("SELECT id FROM vl_probe_trigger WHERE request_key=? FOR UPDATE",String.class,key);
        if(!id.equals(accepted))throw new Problem(409,"该请求号已用于其他内容");
        return get(id);
    }
    private record Proof(String hash,long expires,String used) {}
    private List<Ticket> tickets(String condition,Object... args){
        return db.query("""
            SELECT t.id,t.state,t.reason,c.id,t.kind,t.due_ms,t.latest_ms,t.stop_requested,t.binding,t.plan_id
            FROM vl_probe_trigger t LEFT JOIN vl_probe_call c ON c.request_id=t.id
            """+condition,(r,n)->{
                var b=Json.read(r.getString(9),Binding.class);
                String reason=r.getString(3);
                if("QUEUED".equals(r.getString(2)))reason=r.getLong(6)>System.currentTimeMillis()?"等待计划时点":"等待独占媒体资源";
                return new Ticket(r.getString(1),r.getString(2),reason,r.getString(4),r.getString(5),
                    r.getLong(6),r.getLong(7),r.getBoolean(8),b.route().target().name(),b.route().target().uri(),
                    b.title(),b.choice().flowRevision(),r.getString(10));
            },args);
    }
    public Ticket get(String id){
        var rows=tickets("WHERE t.id=?",id);
        if(rows.isEmpty())throw new Problem(404,"请求不存在");
        return rows.getFirst();
    }
    public Ticket byKey(String key){
        var rows=tickets("WHERE t.request_key=?",key);
        if(rows.isEmpty())throw new Problem(404,"未找到受理记录，请使用原请求号核对");
        return rows.getFirst();
    }
    public List<Ticket> recent(){
        return tickets("ORDER BY (t.state IN ('QUEUED','RESERVED','SENDING','RUNNING','ARCHIVING')) DESC,t.created_ms DESC,t.id LIMIT 60");
    }
    @Transactional public Ticket stop(String id){
        db.update("""
            UPDATE vl_probe_trigger SET stop_requested=TRUE,reason='已请求停止',
            state=IF(state='QUEUED','CANCELLED',state)
            WHERE id=? AND state IN ('QUEUED','RESERVED','SENDING','RUNNING')
            """,id);
        return get(id);
    }
}
