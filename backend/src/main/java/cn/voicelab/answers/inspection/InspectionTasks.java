package cn.voicelab.answers.inspection;

import cn.voicelab.common.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.answers.inspection.InspectionLog.*;

@Service
public final class InspectionTasks {
    private final InspectionSource src;
    private final InspectionEngine engine;
    private final InspectionLog log;
    private final TransactionTemplate tx;
    private final InspectionReceipts receipts;
    public InspectionTasks(InspectionSource src,InspectionEngine engine,InspectionLog log,TransactionTemplate tx,InspectionReceipts receipts){
        this.receipts=receipts;
        this.src=src;this.engine=engine;this.log=log;this.tx=tx;
    }
    public record Selection(List<String> runs,String step){}
    public record Entry(String id,String run,String evidence,int turn,String source,String state,int version){}
    public record Preview(List<Entry> entries,String model,String reader,String judge,int fresh,int skipped,
                          long maxNanoUsd,String signature){}
    public record Submit(Selection selection,String signature,boolean confirmText){}
    private static final Set<String> START=Set.of("NEW","PAUSED","FAILED","INTERRUPTED");
    private static Entry entry(Map<String,Item> found,InspectionSource.Input x,String key,int turn,String source){
        Item old=found.get(key);
        return new Entry(key,x.id(),x.stamp(),turn,source,old==null?"NEW":old.state(),old==null?0:old.version());
    }

    public Preview preview(Selection selection){
        require(selection!=null&&Set.of("LOCAL","JUDGE").contains(Objects.toString(selection.step(),"")),"请选择本机分析或模型复核");
        boolean model=selection.step().equals("JUDGE");
        InspectionSource.validate(selection.runs(),240);
        var inputs=src.inputs(selection.runs());
        var found=new HashMap<String,Item>();
        for(Item item:log.items(inputs))found.put(item.id(),item);
        String reader=engine.version(false),judge=model?engine.version(true):"";
        var items=new ArrayList<Entry>();int skip=0;
        for(String id:selection.runs()){
            var x=inputs.get(id);
            String base=localId(x,reader);
            if(!x.eligible()){skip++;continue;}
            if(!model){
                items.add(entry(found,x,base,0,base));
                continue;
            }
            var prepared=found.get(base);
            if(prepared==null||prepared.local()==null){skip++;continue;}
            for(var t:prepared.local().turns()){
                if(!InspectionEngine.suitable(t)){skip++;continue;}
                int turn=t.slice().turn();
                items.add(entry(found,x,judgeId(base,turn,judge),turn,base));
            }
        }
        int fresh=(int)items.stream().filter(x->START.contains(x.state())).count();
        require(!model||fresh<=120,"一次最多复核 120 轮，请缩小选择范围");
        // 复核协议正文不超过 32768 字节，另留协议空间。按短上下文最高写入价与输出上限预留。
        long max=model?fresh*(36864L*10000+2048L*40000):0;
        String name=model?InspectionEngine.MODEL:"SenseVoice";
        return new Preview(items,name,reader,judge,fresh,skip,max,Json.digest(List.of(selection,items,name,reader,judge,max)));
    }
    public Preview start(Submit submit){
        require(submit!=null&&submit.selection()!=null,"请先检查本次处理范围");
        var select=submit.selection();
        require("LOCAL".equals(select.step())||submit.confirmText(),"请确认本轮与历史转写外发和费用");
        var p=preview(select);
        require(p.signature().equals(submit.signature()),"任务或工作流已变化，请重新预览");
        tx.executeWithoutResult(txStatus->{
            for(var i:p.entries())if(START.contains(i.state())){
                if(i.version()==0){
                    log.db.update("""
                        INSERT INTO vl_inspect_task(id,run_id,evidence,step,turn_no,source_id,reader_hash,judge_hash,state)
                        VALUES(?,?,?,?,?,?,?,?,'QUEUED') ON DUPLICATE KEY UPDATE id=id
                        """,i.id(),i.run(),i.evidence(),select.step(),i.turn(),i.source(),p.reader(),p.judge());
                }else{
                    int n=log.db.update("""
                        UPDATE vl_inspect_task SET state='QUEUED',notice='',version=version+1
                        WHERE id=? AND state=? AND version=?
                        """,i.id(),i.state(),i.version());
                    require(n==1,"复核状态有变化，请重新预览");
                }
                if(i.turn()>0)receipts.approve(i.id(),i.version()+1,p.signature());
            }
        });
        return p;
    }
    public record Change(String id,int version){}
    public int pause(List<Change> changes){
        require(changes!=null&&!changes.isEmpty()&&changes.size()<=480,"请选择需要暂停的任务");
        return tx.execute(s->{
            int count=0;
            for(var c:changes){
                require(c!=null&&c.id()!=null&&c.id().matches("[a-f0-9]{64}"),"复核任务无效");
                int changed=log.db.update("""
                    UPDATE vl_inspect_task SET state='PAUSED',notice='已停止本次核对，已发出的请求可能产生费用',version=version+1
                    WHERE id=? AND version=? AND state IN ('QUEUED','RUNNING')
                    """,c.id(),c.version());
                if(changed==1)receipts.close(c.id(),c.version());
                count+=changed;
            }
            return count;
        });
    }
    record Claim(String id,String run,int turn,int version,String evidence,String source,String reader,String judge){}
    private Claim claim(){
        return tx.execute(s->{
            var pending=log.db.query("""
                SELECT id,run_id,turn_no,version,evidence,source_id,reader_hash,judge_hash FROM vl_inspect_task
                WHERE state='QUEUED' ORDER BY seq LIMIT 1 FOR UPDATE SKIP LOCKED
                """,(r,n)->new Claim(r.getString(1),r.getString(2),r.getInt(3),r.getInt(4),r.getString(5),
                r.getString(6),r.getString(7),r.getString(8)));
            if(pending.isEmpty())return null;
            var c=pending.getFirst();
            log.db.update("UPDATE vl_inspect_task SET state='RUNNING' WHERE id=?",c.id());
            return c;
        });
    }

    public void recover(){
        tx.executeWithoutResult(s->{
            int count=log.db.update("UPDATE vl_inspect_task SET state='INTERRUPTED',version=version+1,notice='任务中断，重新预览后可继续' WHERE state='RUNNING'");
            if(count>0)receipts.recover();
        });
    }
    private void finish(Claim c,String status,String note,Object body){
        tx.executeWithoutResult(s->{
            log.db.update("""
                UPDATE vl_inspect_task SET state=?,version=version+1,notice=?,result=?
                WHERE id=? AND state='RUNNING' AND version=?
                """,status,note,body==null?null:Json.write(body),c.id(),c.version());
            if(c.turn()>0&&body==null)receipts.close(c.id(),c.version());
        });
    }

    public boolean dispatch(BooleanSupplier shuttingDown){
        var c=claim();if(c==null)return false;
        BooleanSupplier stop=()->shuttingDown.getAsBoolean()||log.db.queryForObject(
                "SELECT COUNT(*) FROM vl_inspect_task WHERE id=? AND version=? AND state='RUNNING'",
                Integer.class,c.id(),c.version())!=1;
        try{
            var x=src.inputs(List.of(c.run())).get(c.run());
            require(x.stamp().equals(c.evidence())&&localId(x,c.reader()).equals(c.source()),"录音版本已变化");
            var tracks=src.tracks(x);
            if(stop.getAsBoolean())throw new CancellationException();
            Object result;
            if(c.turn()==0){
                require(c.source().equals(c.id())&&c.judge().isEmpty(),"本机版本已变");
                result=engine.local(x,tracks,c.reader(),stop);
            }else{
                require(!c.judge().isEmpty()&&judgeId(c.source(),c.turn(),c.judge()).equals(c.id()),"复核版本已变化");
                require(engine.version(false).equals(c.reader()),"本机逐词版本已经改变，请重新预览");
                var local=log.ready(c.source(),x);
                require(engine.version(true).equals(c.judge()),"复核版本已改变，须重新预览授权");
                if(stop.getAsBoolean())throw new CancellationException();
                receipts.begin(c.id(),c.version());
                var model=engine.evaluate(local,c.turn(),c.judge(),tracks.assistant(),stop);
                receipts.settle(c.id(),c.version(),model);
                result=model;
            }
            if(stop.getAsBoolean())throw new CancellationException();
            finish(c,"DONE","",result);
        }catch(CancellationException e){
            finish(c,"INTERRUPTED","已停止，未完成部分需重新预览",null);
        }catch(Exception e){
            finish(c,"FAILED",e instanceof Problem?padded(e):"复核中断，请检查本机服务、工作流版本和剩余额度",null);
        }
        return true;
    }
    private static String padded(Exception e){
        String reason=Problem.reason(e);
        return reason.substring(0,Math.min(reason.length(),210));
    }
}
