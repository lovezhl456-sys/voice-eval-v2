package cn.voicelab.replay.store;

import cn.voicelab.common.*;
import cn.voicelab.replay.engine.Journal;
import cn.voicelab.replay.model.Scenes;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.replay.store.RunStore.*;

/** 任务只冻结已存修订，不接受任意网络地址、构建名称或待执行的代码。 */
@Service
public class MediaJobs {
    public record Request(String requestId,String build,String mode,List<String> scenes,String suite,int repeats,
                          String prior,String policy,List<Integer> select,int capacity){}
    private record Pick(String scene,String baseline,int position,int round,String column,Entry previous,boolean run){}
    private final JdbcTemplate db;
    private final Revisions revisions;
    private final Suites suites;
    private final RunStore runs;
    private final AtomicReference<String> stop=new AtomicReference<>();
    public MediaJobs(JdbcTemplate db,Revisions revisions,Suites suites,RunStore runs){
        this.db=db;this.revisions=revisions;this.suites=suites;this.runs=runs;
    }
    static final Set<String> FINISHED=Set.of("COMPLETED","PARTIAL","CANCELLED","INTERRUPTED","FAILED");
    static final Set<String> FAILURES=Set.of("NEW_FAILURE","PERSISTENT","FAILED","MISSING","INCOMPARABLE");
    private static boolean retry(String policy,Entry row){
        return switch(policy){
            case "FAILED" -> Set.of("NEW_FAILURE","PERSISTENT","FAILED").contains(row.outcome());
            case "RECHECK" -> Set.of("MISSING","INCOMPARABLE").contains(row.outcome());
            case "RESUME" -> Set.of("CANCELLED","INTERRUPTED","NOT_TESTED").contains(row.outcome());
            default -> true;
        };
    }
    private List<Pick> picks(Request request){
        String policy=request.policy();
        require(policy!=null&&Set.of("ALL","FAILED","RESUME","RECHECK","SELECT").contains(policy),"执行范围无效");
        if(request.prior()!=null){
            Page prior=runs.page(request.prior());
            require(FINISHED.contains(prior.job().state()),"前一次执行尚未结束");
            require(request.mode().equals(prior.job().mode())&&Objects.equals(request.suite(),prior.job().suite()),
                    "原任务模式或集合版本不符");
            require(request.scenes().isEmpty()&&request.repeats()==1&&!policy.equals("SELECT"),"重试须沿用原批次顺序和遍次");
            return prior.rows().stream().map(row->new Pick(row.scene(),row.baseline(),row.position(),row.round(),row.column(),
                    row,retry(policy,row))).toList();
        }
        require(policy.equals("ALL")||policy.equals("SELECT"),"请选择需要重试的任务");
        var rows=new ArrayList<Pick>();
        var items=request.suite()==null?List.<Suites.Item>of():suites.get(request.suite()).cases();
        require(items.isEmpty()!=request.scenes().isEmpty(),"请选择场景或已冻结的集合");
        int count=items.isEmpty()?request.scenes().size():items.size();
        require(request.repeats()>=1&&request.repeats()<=48&&count<=48&&count*request.repeats()<=48,"一批最多 48 次投递");
        var selected=request.select();
        if(policy.equals("SELECT"))require(selected!=null&&!selected.isEmpty()&&selected.size()<=count&&
                selected.stream().allMatch(i->i!=null&&i>=1&&i<=count),"所选用例不在集合中");
        for(int round=1;round<=request.repeats();round++){
            for(int j=0;j<count;j++){
                var choice=items.isEmpty()?null:items.get(j).choice();
                String scene=choice==null?request.scenes().get(j):choice.scene();
                var slot=String.valueOf((char)('A'+j%5));
                rows.add(new Pick(scene,choice==null?null:choice.baseline(),j+1,round,slot,null,
                        policy.equals("ALL")||selected.contains(j+1)));
            }
        }
        return rows;
    }
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Batch enqueue(Request request){
        String id=Revisions.ticket("job",request.requestId());
        String digest=Json.digest(request);
        var existing=db.queryForList("SELECT signature FROM vl_media_job WHERE id=?",String.class,id);
        if(!existing.isEmpty())return existing(id,digest);
        if(!BuildInfo.CURRENT.digest().equals(request.build()))throw new Problem(409,"执行程序已变化，请刷新后核对版本");
        require("VIRTUAL".equals(request.mode())||"LOOP".equals(request.mode()),"运行模式无效");
        int capacity=request.capacity()==0?Journal.CAPACITY:request.capacity();
        require(capacity>0&&capacity<=Journal.CAPACITY&&request.scenes()!=null,"请核对场景和记录上限");
        var rows=picks(request);
        require(rows.stream().anyMatch(Pick::run),"没有符合重试条件的用例");
        int frames=0;var checked=new HashMap<String,Integer>();
        for(var row:rows)if(row.run()){
            frames+=checked.computeIfAbsent(row.scene(),key->{
                var plan=Scenes.plan(revisions.scene(key));
                if("LOOP".equals(request.mode()))require(plan.loopRestrictions().isEmpty(),String.join("、",plan.loopRestrictions()));
                return plan.maxFrames();
            });
        }
        if("LOOP".equals(request.mode()))require(frames<=15000,"单个实时任务的最长观测时间为 300 秒，请分批运行");
        if(db.queryForObject("SELECT COUNT(*) FROM vl_media_job WHERE state='QUEUED'",Integer.class)>=24)
            throw new Problem(429,"已有 24 组实验在等待，请稍后再运行");
        try{
            db.update("""
                INSERT INTO vl_media_job(id,signature,mode,suite_id,prior_id,build,state,capacity,total)
                VALUES(?,?,?,?,?,?,'QUEUED',?,?)
                """,id,digest,request.mode(),request.suite(),request.prior(),Json.write(BuildInfo.CURRENT),capacity,rows.size());
        }catch(org.springframework.dao.DuplicateKeyException duplicate){return existing(id,digest);}
        int n=0;
        for(var p:rows){
            var ref=p.previous();
            boolean skip=!p.run();
            String reason=skip?(ref==null?"未选中":"本轮未重跑，原结果 "+ref.outcome()):"";
            db.update("""
                INSERT INTO vl_media_run(id,job_id,ordinal_no,case_no,slot,round_no,scene_id,baseline_id,previous_id,state,outcome,note)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                """,Revisions.ticket("row",id+"_"+(++n)),id,n,p.position(),p.column(),p.round(),p.scene(),p.baseline(),
                    ref==null?null:ref.id(),skip?"SKIPPED":"QUEUED",skip?(ref==null?"NOT_TESTED":"SKIPPED"):"WAITING",reason);
        }
        return runs.batch(id);
    }
    private Batch existing(String id,String digest){
        String found=db.queryForObject("SELECT signature FROM vl_media_job WHERE id=?",String.class,id);
        if(!digest.equals(found))throw new Problem(409,"请求编号对应另一项任务，请检查已提交的任务");
        return runs.batch(id);
    }
    String locked(String id){
        var rows=db.queryForList("SELECT state FROM vl_media_job WHERE id=? FOR UPDATE",String.class,id);
        if(rows.isEmpty())throw new Problem(404,"没有找到原任务");
        return rows.getFirst();
    }
    @Transactional
    public Batch cancel(String id){
        var state=locked(Revisions.id(id));
        if("RUNNING".equals(state)||"QUEUED".equals(state)){
            boolean active=state.equals("RUNNING");
            db.update("UPDATE vl_media_job SET state=?,note='用户停止，保留已完成投递' WHERE id=?",active?"STOPPING":"CANCELLED",id);
            db.update("UPDATE vl_media_run SET state='CANCELLED',outcome='CANCELLED' WHERE job_id=? AND state='QUEUED'",id);
            if(active)stop.set(id);
        }
        return runs.batch(id);
    }
    boolean cancelled(String id){return id.equals(stop.get());}
}
