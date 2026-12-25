package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.systems.Targets;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import static cn.voicelab.common.Problem.require;

/** 固定任务仅在通话之间暂停。暂停保留原队列和已完成记录，继续时重新核对剩余范围。 */
@Service
public class BatchControl {
    private final JdbcTemplate db;
    private final Planner planner;
    private final Targets targets;
    private final RunPermission permission;
    public record Resume(String revision,boolean authorized) {}
    public record Remaining(String title,String mode,int total,int remaining,BigDecimal estimate,
                            boolean external,List<String> disclosure,String revision) {}
    BatchControl(JdbcTemplate db,Planner planner,Targets targets,RunPermission permission){
        this.permission=permission;
        this.db=db;this.planner=planner;this.targets=targets;
    }

    Plan validated(String id) {
        Plan plan=planner.get(id);
        Plan checked=planner.recheck(plan);
        require(checked.signature().equals(plan.signature()),"系统或线路配置发生变化，请重新预检");
        if(plan.external()){
            Integer confirmed=db.queryForObject("""
                SELECT COUNT(*) FROM vl_authorization
                WHERE job_id=? AND signature=? AND reserved=? AND budget>=reserved
                """,Integer.class,id,plan.signature(),plan.estimate());
            require(confirmed!=null && confirmed==1,"未找到匹配的材料外发与费用授权");
        }
        return plan;
    }

    private String lock(String id,boolean admin){
        var rows=db.queryForList("""
            SELECT status,scope,plan->>'$.external' external_task FROM vl_job WHERE id=? FOR UPDATE
            """,id);
        if(rows.isEmpty())throw new Problem(404,"未找到任务");
        var row=rows.get(0);
        require("FIXED".equals(row.get("scope")),"只能暂停固定录音任务，实时通话不能续接");
        if("true".equals(row.get("external_task"))&&!admin)throw new Problem(403,"外发任务需要管理授权");
        return row.get("status").toString();
    }

    @Transactional
    public Map<String,Object> pause(String id,boolean admin){
        String state=lock(id,admin);
        if(Set.of("PAUSED","PAUSING").contains(state))return Map.of("status",state);
        require(Set.of("QUEUED","RUNNING").contains(state),"该任务已经结束或正在停止");
        Integer count=db.queryForObject("SELECT COUNT(*) FROM vl_run WHERE job_id=? AND status='QUEUED'",Integer.class,id);
        require(count!=null&&count>0,"已进入最后一通，没有剩余通话可暂停");
        boolean queued=state.equals("QUEUED");
        String next=queued?"PAUSED":"PAUSING";
        db.update("UPDATE vl_job SET status=?,notice=? WHERE id=?",next,
                queued?"任务已暂停，尚未继续执行":"将在本通结束后暂停，已执行结果会保留",id);
        return Map.of("status",next);
    }

    @Transactional
    public Remaining preview(String id,boolean admin){
        permission.check(id);
        require("PAUSED".equals(lock(id,admin)),"请等待任务暂停后再继续");
        var plan=validated(id);
        planner.checkLocalAccess(plan,admin);
        var rows=db.queryForList("""
            SELECT id,target_id FROM vl_run WHERE job_id=? AND reused_id IS NULL AND status='QUEUED'
            ORDER BY ordinal_no
            """,id);
        require(!rows.isEmpty(),"该任务没有剩余通话");
        Map<String,BigDecimal> rates=new HashMap<>();
        BigDecimal amount=BigDecimal.ZERO;
        var ids=new ArrayList<String>();
        for(var r:rows){
            String target=r.get("target_id").toString();
            ids.add(r.get("id").toString());
            amount=amount.add(rates.computeIfAbsent(target,key->targets.get(key).config().reserve()));
        }
        require(amount.compareTo(plan.estimate())<=0,"剩余预留超过原计划");
        return new Remaining(plan.title(),plan.mode(),plan.total(),rows.size(),amount,plan.external(),
                plan.disclosure(),Json.digest(List.of(id,plan.signature(),ids,amount)));
    }

    @Transactional
    public Map<String,String> resume(String id,Resume confirmation,boolean admin){
        var rest=preview(id,admin);
        if(!rest.revision().equals(confirmation.revision()))throw new Problem(409,"剩余执行范围已变，请重新核对");
        require(!rest.external()||(admin&&confirmation.authorized()),"请确认本次继续发送的范围和费用");
        db.update("UPDATE vl_job SET status='QUEUED',notice='已恢复排队，只执行剩余通话' WHERE id=?",id);
        return Map.of("status","QUEUED");
    }
}
