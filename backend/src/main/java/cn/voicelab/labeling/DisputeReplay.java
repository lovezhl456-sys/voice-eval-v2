package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.LabelPrediction.*;

// 只发送选定上下文内的 PCM，复判输出不写入声学建议、人工意见或用例参考。
@Service
public class DisputeReplay {
    public record Request(String requestId,String context,String engine){}
    private final JdbcTemplate db;
    private final LabelEngine engine;
    private final AudioStore audio;
    private final TransactionTemplate tx;
    public DisputeReplay(JdbcTemplate db,LabelEngine engine,AudioStore audio,TransactionTemplate tx){
        this.db=db;this.engine=engine;this.audio=audio;this.tx=tx;
    }
    public Object list(String item){
        var rows=db.queryForList("""
            SELECT id,context_name AS context,engine,state,notice,result,created FROM vl_check_replay
            WHERE item_id=? ORDER BY created DESC,id
            """,item);
        for(var row:rows)if(row.get("result")!=null)row.put("result",Json.parse(row.get("result").toString()));
        return Map.of("available",engine.available(),"entries",rows);
    }
    @Transactional
    public Object start(String item,Request req){
        require(req.requestId()!=null&&req.requestId().matches("[A-Za-z0-9_-]{12,80}"),"缺少请求号");
        require("PREFIX".equals(req.context())||"FULL".equals(req.context()),"请核对复判范围");
        require("basic".equals(req.engine())||"local".equals(req.engine()),"仅支持本机复判");
        var rows=db.queryForList("""
             SELECT i.state,r.subject FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
             WHERE i.id=? FOR UPDATE
             """,item);
        require(rows.size()==1,"没有此任务");
        var prior=db.queryForList("SELECT id,item_id,engine,context_name FROM vl_check_replay WHERE request_key=?",req.requestId());
        if(!prior.isEmpty()){
            var r=prior.getFirst();
            require(item.equals(r.get("item_id"))&&req.engine().equals(r.get("engine"))&&req.context().equals(r.get("context_name")),
                    "提交号已占用，请刷新");
            return Map.of("id",r.get("id"));
        }
        var target=rows.getFirst();
        require("CONFLICT".equals(target.get("state")),"仅在两人提交后且仍有分歧时允许复判");
        require(!"PREFIX".equals(req.context())||"TURN".equals(target.get("subject")),"只有话轮判断区分前后文");
        require(!req.engine().equals("local")||engine.available(),"本机模型不可用，请人工复听");
        require(db.queryForObject("SELECT COUNT(*) FROM vl_check_replay WHERE item_id=? AND state IN ('QUEUED','RUNNING')",
                Integer.class,item)==0,"已有复判正在排队或执行");
        String id=UUID.randomUUID().toString();
        db.update("INSERT INTO vl_check_replay(id,item_id,request_key,engine,context_name,state) VALUES(?,?,?,?,?,'QUEUED')",
                id,item,req.requestId(),req.engine(),req.context());
        return Map.of("id",id);
    }
    void recover(){
        db.update("UPDATE vl_check_replay SET state='INTERRUPTED',notice='服务中断，若仍有分歧可重新申请' WHERE state='RUNNING'");
    }
    private record Job(String id,String engine,String context,JsonNode doc,JsonNode window){}
    private Job claim(){
        var ids=db.queryForList("SELECT id FROM vl_check_replay WHERE state='QUEUED' ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED",String.class);
        if(ids.isEmpty())return null;
        String id=ids.getFirst();
        var row=db.queryForMap("""
              SELECT p.engine,p.context_name,i.task,i.state,a.payload
              FROM vl_check_replay p JOIN vl_check_item i ON p.item_id=i.id
              JOIN vl_annotation a ON a.id=i.annotation_id AND a.version=i.version WHERE p.id=?
              """,id);
        if(!"CONFLICT".equals(row.get("state"))){
            db.update("UPDATE vl_check_replay SET state='SKIPPED',notice='已裁决，跳过复判' WHERE id=?",id);
            return null;
        }
        db.update("UPDATE vl_check_replay SET state='RUNNING' WHERE id=?",id);
        return new Job(id,row.get("engine").toString(),row.get("context_name").toString(),
                Json.parse(row.get("payload").toString()),Json.parse(row.get("task").toString()));
    }
    boolean dispatch(BooleanSupplier closing){
        var job=tx.execute(s->claim());
        if(job==null)return false;
        try{
            var w=job.window();
            int from=w.path("from").asInt(),to=w.path("PREFIX".equals(job.context())?"stop":"to").asInt();
            require(from>=0&&to>from&&to-from<=33000,"复判区间异常");
            var x=slice(job.doc().path("track").asText(),from,to);
            var y=slice(job.doc().path("other").asText(""),from,to);
            var result=Json.MAPPER.createObjectNode().put("fromMs",from).put("toMs",to)
                    .put("source",Json.hash(Audio.raw(x)));
            var list=result.putArray("items");
            engine.predict(job.engine(),job.doc().path("lang").asText(),x,y,0,new LabelEngine.Sink(){
                private Meta meta;
                public void begin(Meta m){
                    m.validate(to-from);meta=m.processed(job.engine());
                    result.put("algorithm",meta.algorithm()).put("fingerprint",meta.fingerprint()).put("revision",meta.revision());
                }
                public void receive(Part p){
                    var d=draft(p,meta,to-from,job.id(),list.size(),y.length>0);
                    d.retain("startMs","endMs","endScore","overlapMs","text","pauses","risks");
                    list.add(d);
                }
            },closing);
            db.update("UPDATE vl_check_replay SET state='COMPLETED',result=?,notice=? WHERE id=? AND state='RUNNING'",
                    Json.write(result),list.isEmpty()?"未检出语音，请人工复听":"仅供核对，不计入独立票数",job.id());
        }catch(RuntimeException e){
            db.update("UPDATE vl_check_replay SET state=?,notice=? WHERE id=? AND state='RUNNING'",
                    closing.getAsBoolean()?"INTERRUPTED":"FAILED",e instanceof Problem?e.getMessage():"复判异常，请核对模型或改用人工",job.id());
        }
        return true;
    }
    private short[] slice(String track,int from,int to){
        if(track.isBlank())return new short[0];
        var pcm=Audio.annotationTrack(audio.file(track));
        require(pcm.length>=to*16,"音轨不完整，请直接复听");
        return Arrays.copyOfRange(pcm,from*16,to*16);
    }
}
