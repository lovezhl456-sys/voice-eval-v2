package cn.voicelab.answers;

import cn.voicelab.common.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.concurrent.CancellationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;

// 一通一次。签名绑定源音轨及两个引擎的版本，重复点击只会返回同一项。暂存转写不跨模型复用。
@Service
public final class AnswerTasks {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final AnswerSources sources;
    private final AnswerEngine engine;
    public AnswerTasks(JdbcTemplate db,TransactionTemplate tx,AnswerSources sources,AnswerEngine engine){
        this.db=db;this.tx=tx;this.sources=sources;this.engine=engine;
    }
    public record Selection(List<String> ids,boolean judge,String model){}
    public record Submit(Selection selection,String signature,boolean allowExternalText){}
    public record Item(String run,String task,String evidence,String state){}
    public record Preview(List<Item> items,String asr,String judge,String model,String signature){}
    private static String task(String evidence,String asr,String judge){
        return Json.digest(List.of("answer-check-v1",evidence,asr,judge));
    }
    public Preview preview(Selection request){
        require(request!=null,"请选择要核对的通话");
        var scans=sources.inspect(request.ids(),true);
        var versions=engine.versions(request.judge(),request.model());
        var keys=scans.stream().map(s->task(s.evidence(),versions.speech(),versions.judge())).toList();
        var existing=new HashMap<String,String>();
        db.query("SELECT id,state FROM vl_answer_task WHERE id IN ("+String.join(",",Collections.nCopies(keys.size(),"?"))+")",
                rs->{existing.put(rs.getString(1),rs.getString(2));},keys.toArray());
        var items=new ArrayList<Item>();
        for(int i=0;i<keys.size();i++){
            var s=scans.get(i);
            var key=keys.get(i);
            items.add(new Item(s.id(),key,s.evidence(),existing.getOrDefault(key,"NEW")));
        }
        return new Preview(items,versions.speech(),versions.judge(),versions.model(),Json.digest(keys));
    }
    public Preview submit(Submit body){
        require(body!=null&&body.selection()!=null,"请先预览本次核对范围");
        require(!body.selection().judge()||body.allowExternalText(),"请确认将所选转写发送给 GPT 并计入每日费用");
        var plan=preview(body.selection());
        if(!plan.signature().equals(body.signature()))throw new Problem(409,"录音、选择或引擎版本已变化，请重新预览");
        tx.executeWithoutResult(s->{
            // 交叉提交的行锁顺序一致。已暂停、失败或完成的任务不被隐式重新排队。
            for(var item:plan.items().stream().sorted(Comparator.comparing(Item::task)).toList()){
                if(!item.state().equals("NEW"))continue;
                db.update("""
                    INSERT INTO vl_answer_task(id,run_id,evidence,asr,judge_hash,asr_model,state) VALUES (?,?,?,?,?,?,'QUEUED')
                    ON DUPLICATE KEY UPDATE id=id
                    """,item.task(),item.run(),item.evidence(),plan.asr(),plan.judge(),plan.model());
            }
        });
        return plan;
    }
    public record Change(String task,int version){}
    public record Control(String action,List<Change> items,boolean allowExternalText){}
    public int control(Control control){
        var items=control.items();
        require(items!=null&&!items.isEmpty()&&items.size()<=120&&items.stream().allMatch(i->i!=null&&i.version()>0
                &&i.task()!=null&&i.task().matches("[0-9a-f]{64}"))&&items.stream().map(Change::task).distinct().count()==items.size(),
                "请选择要操作的有效任务");
        boolean pause="pause".equals(control.action());
        require(pause||"resume".equals(control.action()),"请选择暂停或继续");
        return tx.execute(s->{
            int changed=0;
            for(var item:items.stream().sorted(Comparator.comparing(Change::task)).toList()){
                if(!pause&&!control.allowExternalText()){
                    var paid=db.queryForObject("SELECT COUNT(*) FROM vl_answer_task WHERE id=? AND version=? AND judge_hash<>''",
                            Integer.class,item.task(),item.version());
                    require(paid!=null&&paid==0,"继续 GPT 复核前请确认文字外发和费用");
                }
                // 正常完成、正在被他人修改的项跳过，保留本次批量中能操作的其他项。
                changed+=db.update(pause?"""
                    UPDATE vl_answer_task SET state='PAUSED',version=version+1,notice='已暂停，保留已转写的声道'
                    WHERE id=? AND version=? AND state IN ('RUNNING','QUEUED')
                    """:"""
                    UPDATE vl_answer_task SET state='QUEUED',version=version+1,notice=''
                    WHERE id=? AND version=? AND state IN ('PAUSED','FAILED','INTERRUPTED')
                    """,item.task(),item.version());
            }
            return changed;
        });
    }
    private record Claim(String id,String run,int version,String evidence,String asr,String judge,String model,AnswerEngine.Result prior,boolean more){}
    private Claim claim(){
        return tx.execute(s->{
            var head=db.queryForList("SELECT seq FROM vl_answer_task WHERE state='QUEUED' ORDER BY seq LIMIT 1",Long.class);
            if(head.isEmpty())return null;
            // 每组最多 48 通，优先完成同阶段以复用模型和提示。后续提交不能持续挤掉前组的复核。
            var tasks=db.query("""
                SELECT id,run_id,version,evidence,asr,judge_hash,result,asr_model FROM vl_answer_task
                WHERE state='QUEUED' AND seq<=?
                ORDER BY result IS NOT NULL,JSON_TYPE(result->'$.advice')='OBJECT',seq
                LIMIT 2 FOR UPDATE SKIP LOCKED
                """,(r,n)->new Claim(r.getString(1),r.getString(2),r.getInt(3),r.getString(4),r.getString(5),r.getString(6),r.getString(8),
                    r.getString(7)==null?null:Json.read(r.getString(7),AnswerEngine.Result.class),false),
                    ((head.getFirst()-1)/48+1)*48);
            if(tasks.isEmpty())return null;
            var t=tasks.getFirst();
            db.update("UPDATE vl_answer_task SET state='RUNNING',notice='核对原声' WHERE id=?",t.id());
            boolean more=tasks.size()>1&&(t.prior()==null)==(tasks.getLast().prior()==null);
            return new Claim(t.id(),t.run(),t.version(),t.evidence(),t.asr(),t.judge(),t.model(),t.prior(),more);
        });
    }
    // 只在持有实例的媒体执行锁时恢复。推理和文件校验不占用数据库事务。
    public void recover(){
        db.update("""
            UPDATE vl_answer_task SET state='INTERRUPTED',version=version+1,notice='服务中断，请核对后继续'
            WHERE state='RUNNING'
            """);
    }
    private void finish(Claim t,String state,String notice,AnswerEngine.Result result){
        db.update("""
            UPDATE vl_answer_task SET state=?,version=version+?,notice=?,result=COALESCE(?,result)
            WHERE id=? AND state='RUNNING' AND version=?
            """,state,state.equals("QUEUED")?0:1,notice,result==null?null:Json.write(result),t.id(),t.version());
    }
    public boolean dispatch(BooleanSupplier closing){
        var t=claim();
        if(t==null)return false;
        BooleanSupplier stopped=()->closing.getAsBoolean()||db.queryForObject("""
            SELECT COUNT(*) FROM vl_answer_task WHERE id=? AND version=? AND state='RUNNING'
            """,Integer.class,t.id(),t.version())!=1;
        try{
            var call=sources.get(t.run());
            require(call.scan().ready()&&call.scan().evidence().equals(t.evidence())&&
                    task(t.evidence(),t.asr(),t.judge()).equals(t.id()),"音轨或证据已变化，请返回复核页重新预览");
            var result=engine.step(call,new AnswerEngine.Versions(t.asr(),t.judge(),t.model()),t.prior(),t.more(),stopped,stage->{
                if(db.update("UPDATE vl_answer_task SET notice=? WHERE id=? AND state='RUNNING' AND version=?",
                        stage,t.id(),t.version())!=1)throw new CancellationException();
            });
            if(stopped.getAsBoolean())throw new CancellationException();
            boolean next=!t.judge().isEmpty()&&(result.advice()==null||"PENDING".equals(result.advice().status()));
            if(next)finish(t,"QUEUED",result.advice()==null?"转写完成，等待核对回答":"等待核对双方话题",result);
            else finish(t,"DONE","",result);
        }catch(CancellationException ex){
            finish(t,"INTERRUPTED","本机处理已中断，请核对后继续",null);
        }catch(Exception ex){
            finish(t,"FAILED",ex instanceof Problem?ex.getMessage():"回答核对中断，请检查本机引擎或重新载入原始记录",null);
        }
        return true;
    }
}
