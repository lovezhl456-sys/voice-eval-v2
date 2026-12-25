package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.labeling.quality.PolicyService;
import com.fasterxml.jackson.databind.node.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.LabelPrediction.*;

@Service
public class LabelRunner {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final LabelEngine engine;
    private final Labels labels;
    private final AudioStore audio;
    private final LabelTasks tasks;
    private final PolicyService policies;
    private final DisputeReplay replays;
    public LabelRunner(JdbcTemplate db,TransactionTemplate tx,LabelEngine engine,Labels labels,AudioStore audio,LabelTasks tasks,PolicyService policies,DisputeReplay replays){
        this.replays=replays;
        this.policies=policies;
        this.db=db;this.tx=tx;this.engine=engine;this.labels=labels;this.audio=audio;this.tasks=tasks;
    }
    private record Ticket(String id,String doc,int base,String engine,int done,String fingerprint,String batch){}
    // 由媒体执行器在持有实例独占锁时调用。重启后不能擅自重发正在处理的录音。
    public void recover(){
        replays.recover();
        db.update("""
            UPDATE vl_label_task SET state='INTERRUPTED',notice='服务中断，请核对后继续'
            WHERE state='RUNNING'
            """);
    }
    public boolean dispatch(BooleanSupplier closing){
        if(replays.dispatch(closing))return false;
        Ticket t=tx.execute(status->{
            var queue=db.query("""
                SELECT id,annotation_id,base_version,engine,done,metadata->>'$.fingerprint' fingerprint,request_id
                FROM vl_label_task WHERE state='QUEUED' ORDER BY created,id LIMIT 1 FOR UPDATE SKIP LOCKED
                """,(rs,n)->new Ticket(rs.getString(1),rs.getString(2),rs.getInt(3),rs.getString(4),rs.getInt(5),rs.getString(6),rs.getString(7)));
            if(queue.isEmpty())return null;
            var item=queue.getFirst();
            db.update("UPDATE vl_label_task SET state='RUNNING',notice='正在定位声音和停顿' WHERE id=?",item.id());
            return item;
        });
        if(t==null)return false;
        try{
            var doc=labels.get(t.doc(),t.base(),false);
            String otherKey=doc.path("other").asText("");
            var a=Audio.annotationTrack(audio.file(doc.path("track").asText()));
            var b=otherKey.isEmpty()?new short[0]:Audio.annotationTrack(audio.file(otherKey));
            int duration=doc.path("durationMs").asInt();
            require(a.length/16==duration && (b.length==0||a.length==b.length),"录音时长或分轨不一致，请先核对原件");
            var sink=new Checkpoint(t,duration,b.length>0,closing);
            boolean more="local".equals(t.engine()) && db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM vl_label_task WHERE request_id=? AND engine='local' AND state='QUEUED')
                """,Integer.class,t.batch())==1;
            engine.predict(t.engine(),doc.path("lang").asText(),a,b,t.done(),sink,
                    ()->closing.getAsBoolean()||!running(t.id()),Json.digest(t.batch()),more);
            tx.executeWithoutResult(s->finish(t));
            try{
                policies.incoming(t.doc());
            }catch(RuntimeException e){
                db.update("""
                    UPDATE vl_label_task SET notice='建议已保留，自动采纳未完成，请到标注质检核对'
                    WHERE id=? AND state='COMPLETED'
                    """,t.id());
            }
            return more;
        }catch(CancellationException ex){
            fail(t,"INTERRUPTED","处理已中断，请核对后继续");
        }catch(Exception ex){
            fail(t,closing.getAsBoolean()?"INTERRUPTED":"FAILED",Problem.reason(ex));
        }
        return false;
    }
    private boolean running(String id){
        return "RUNNING".equals(db.queryForObject("SELECT state FROM vl_label_task WHERE id=?",String.class,id));
    }
    private void fail(Ticket t,String status,String message){
        db.update("UPDATE vl_label_task SET state=?,notice=? WHERE id=? AND state='RUNNING'",status,message,t.id());
    }
    private final class Checkpoint implements LabelEngine.Sink {
        private final Ticket ticket;
        private final int duration;
        private final boolean other;
        private final BooleanSupplier closing;
        private int n;
        private int last;
        private Meta meta;
        Checkpoint(Ticket t,int duration,boolean other,BooleanSupplier closing){
            ticket=t;this.duration=duration;this.other=other;this.closing=closing;n=t.done();
            if(n>0)last=db.queryForObject("""
                SELECT payload->>'$.endMs' FROM vl_label_chunk WHERE task_id=? AND position_no=?
                """,Integer.class,t.id(),n-1);
        }
        public void begin(Meta value){
            value.validate(duration);meta=value.processed(ticket.engine());
            require(meta.total()>0,"未检测到可标注声音，请核对主轨、静音或录音音量");
            require(n<=meta.total() && (ticket.fingerprint()==null||ticket.fingerprint().equals(meta.fingerprint())),
                    "模型或分段规则已变，请重新预标。已保存的旧建议可查看");
            if(db.update("""
                UPDATE vl_label_task SET total=?,metadata=?,notice='正在生成片段建议'
                WHERE id=? AND state='RUNNING'
                """,meta.total(),Json.write(meta),ticket.id())!=1)throw new CancellationException();
        }
        public void receive(Part part){
            if(closing.getAsBoolean())throw new CancellationException();
            require(part.start()>=last&&n<meta.total(),"预标片段顺序或数量异常");
            var value=draft(part,meta,duration,ticket.id(),n,other);
            tx.executeWithoutResult(s->{
                if(db.update("UPDATE vl_label_task SET done=done+1 WHERE id=? AND state='RUNNING' AND done=?",ticket.id(),n)!=1)
                    throw new CancellationException();
                db.update("INSERT INTO vl_label_chunk(task_id,position_no,payload) VALUES(?,?,?)",ticket.id(),n,Json.write(value));
            });
            last=part.end();n++;
        }
    }
    private void finish(Ticket t){
        var doc=labels.get(t.doc(),0,true);
        var current=db.queryForMap("SELECT state,done,total FROM vl_label_task WHERE id=? FOR UPDATE",t.id());
        if(!"RUNNING".equals(current.get("state")))return;
        var results=tasks.parts(t.doc(),t.id());
        require(!results.isEmpty()&&current.get("done").equals(current.get("total"))&&current.get("done").equals(results.size()),
                "预标结果不完整，请继续原任务");
        Integer version=null;
        // 仅首次填充完全未动过的空记录。重跑或人工先保存时，建议只能由人逐项采用。
        if(doc.path("version").asInt()==t.base()&&doc.path("items").isEmpty()){
            version=t.base()+1;
            var items=(ArrayNode)doc.path("items");results.forEach(items::add);
            doc.put("proposal",t.id());
            labels.append(doc,version);
        }
        db.update("UPDATE vl_label_task SET state='COMPLETED',output_version=?,notice=? WHERE id=?",version,
                version==null?"已有内容保持不变，可对照新建议":"候选已填入待审核版本，尚未人工确认",t.id());
    }
}
