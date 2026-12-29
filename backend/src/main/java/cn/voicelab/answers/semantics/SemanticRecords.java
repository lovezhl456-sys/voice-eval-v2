package cn.voicelab.answers.semantics;

import cn.voicelab.common.Json;
import cn.voicelab.answers.JudgeReceipt;
import cn.voicelab.labeling.semantic.SemanticInput.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.util.*;
import java.sql.*;
import static cn.voicelab.common.Problem.require;

/** 每次授权独立留存，未收到回执时保留未知金额。轮询不重读音轨。 */
@Repository
class SemanticRecords {
    private final JdbcTemplate db;
    SemanticRecords(JdbcTemplate db){this.db=db;}
    record Attempt(String key,int attempt,String batch,String model,String processor,String state,String created,
                   Long nanoUsd,Integer inputTokens,Integer outputTokens,Integer cachedTokens,Integer writtenTokens,
                   SemanticRules.Checked suggestion){}
    record Edition(int revision,String sample,String fingerprint,String reviewer,Integer attempt,Integer rubric,
                   String created,SemanticRules.Checked reference){}
    static boolean active(String state){return "QUEUED".equals(state)||"RUNNING".equals(state);}
    private static Attempt read(ResultSet r,int i)throws SQLException{
        var raw=r.getString("draft");
        return new Attempt(r.getString("source_key"),r.getInt("attempt"),r.getString("batch"),r.getString("model_name"),
                r.getString("processor"),r.getString("state"),r.getTimestamp("created").toInstant().toString(),
                r.getObject("nano_usd",Long.class),r.getObject("input_tokens",Integer.class),r.getObject("output_tokens",Integer.class),
                r.getObject("cached_tokens",Integer.class),r.getObject("written_tokens",Integer.class),
                raw==null?null:Json.read(raw,SemanticRules.Checked.class));
    }
    private static Edition edition(ResultSet r,int i)throws SQLException{
        return new Edition(r.getInt("revision"),r.getString("sample_id"),r.getString("fingerprint"),
                r.getString("reviewer"),r.getObject("attempt",Integer.class),r.getObject("rubric_revision",Integer.class),
                r.getTimestamp("created").toInstant().toString(),Json.read(r.getString("payload"),SemanticRules.Checked.class));
    }
    List<Attempt> attempts(List<String> keys,boolean history){
        if(keys.isEmpty())return List.of();
        require(keys.size()<=200&&keys.stream().allMatch(k->k!=null&&k.matches("[a-f0-9]{64}")),"请核对语义批次");
        String sql="SELECT t.* FROM vl_semantic_task t WHERE source_key IN ("+String.join(",",Collections.nCopies(keys.size(),"?"))+")";
        if(!history)sql+=" AND NOT EXISTS(SELECT 1 FROM vl_semantic_task b WHERE b.source_key=t.source_key AND b.attempt>t.attempt)";
        return db.query(sql+" ORDER BY t.attempt DESC",SemanticRecords::read,keys.toArray());
    }
    Map<String,Attempt> latest(List<Source> rows){
        var map=new HashMap<String,Attempt>();
        for(var t:attempts(rows.stream().map(x->x.pin().key()).toList(),false))map.put(t.key(),t);
        return map;
    }
    record Approval(String sample,String fingerprint,int revision,Integer rubric){}
    Map<String,Approval> approved(List<Source> sources){
        if(sources.isEmpty())return Map.of();
        var result=new HashMap<String,Approval>();
        var keys=sources.stream().map(s->s.pin().key()).toList();
        db.query("""
           SELECT source_key,sample_id,fingerprint,revision,rubric_revision FROM vl_semantic_case a
           WHERE source_key IN (%s) AND NOT EXISTS (SELECT 1 FROM vl_semantic_case b
             WHERE a.source_key=b.source_key AND b.revision>a.revision)
           """.formatted(String.join(",",Collections.nCopies(keys.size(),"?"))),rs->{
            result.put(rs.getString(1),new Approval(rs.getString(2),rs.getString(3),rs.getInt(4),rs.getObject(5,Integer.class)));
        },keys.toArray());
        return result;
    }
    List<Edition> versions(String key){
        return db.query("SELECT * FROM vl_semantic_case WHERE source_key=? ORDER BY revision DESC",SemanticRecords::edition,key);
    }
    Edition duplicate(String key,String token){
        var items=db.query("SELECT * FROM vl_semantic_case WHERE source_key=? AND submission=? FOR UPDATE",
                SemanticRecords::edition,key,token);
        return items.isEmpty()?null:items.getFirst();
    }
    int revision(String key){
        var versions=db.queryForList("SELECT revision FROM vl_semantic_case WHERE source_key=? ORDER BY revision DESC LIMIT 1 FOR UPDATE",
                Integer.class,key);
        return versions.isEmpty()?0:versions.getFirst();
    }
    void record(Pin p,int revision,String sample,String fp,String reviewer,Integer attempt,Integer rubric,String token,SemanticRules.Checked data){
        db.update("""
              INSERT INTO vl_semantic_case(source_key,revision,annotation_id,version,position_no,sample_id,fingerprint,
                reviewer,attempt,rubric_revision,submission,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
              """,p.key(),revision,p.id(),p.version(),p.index(),sample,fp,reviewer,attempt,rubric,token,Json.write(data));
    }
    void recover(){
        db.update("UPDATE vl_semantic_task SET state='CANCELED',nano_usd=0 WHERE state='QUEUED'");
        db.update("UPDATE vl_semantic_task SET state='UNKNOWN' WHERE state='RUNNING'");
    }
    void enqueue(Pin p,int attempt,String batch,String processor,String approval){
        db.update("""
              INSERT INTO vl_semantic_task(source_key,attempt,batch,annotation_id,version,position_no,model_name,processor,approval,state)
              VALUES(?,?,?,?,?,?,?,?,?,'QUEUED')
              """,p.key(),attempt,batch,p.id(),p.version(),p.index(),JudgeReceipt.MODEL,processor,approval);
    }
    boolean running(Pin p,String batch){
        return db.update("UPDATE vl_semantic_task SET state='RUNNING' WHERE source_key=? AND batch=? AND state='QUEUED'",p.key(),batch)==1;
    }
    int cancel(String batch){
        return db.update("UPDATE vl_semantic_task SET state='CANCELED',nano_usd=0 WHERE batch=? AND state='QUEUED'",batch);
    }
    void failed(Pin p,String batch){
        db.update("""
            UPDATE vl_semantic_task SET nano_usd=IF(state='QUEUED',0,NULL),state=IF(state='QUEUED','STALE','UNKNOWN')
            WHERE source_key=? AND batch=? AND state IN ('QUEUED','RUNNING')
            """,p.key(),batch);
    }
    void complete(Pin p,String batch,String state,SemanticEngine.Result result,SemanticRules.Checked data){
        db.update("""
            UPDATE vl_semantic_task SET state=?,nano_usd=?,input_tokens=?,output_tokens=?,cached_tokens=?,written_tokens=?,draft=?
            WHERE source_key=? AND batch=? AND state='RUNNING'
            """,state,result.cost(),result.inputTokens(),result.outputTokens(),result.cachedTokens(),result.writtenTokens(),
                data==null?null:Json.write(data),p.key(),batch);
    }
    int busy(){return db.queryForObject("SELECT COUNT(*) FROM vl_semantic_task WHERE state IN ('QUEUED','RUNNING')",Integer.class);}
}
