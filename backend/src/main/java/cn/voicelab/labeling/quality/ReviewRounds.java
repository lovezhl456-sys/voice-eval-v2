package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.quality.ReviewRules.*;

@Service
public class ReviewRounds {
    public record Entry(String id,int version,Integer index){}
    public record Create(String requestId,String title,String subject,String stratum,int count,List<Entry> entries){}
    private final JdbcTemplate db;
    private final ReviewCatalog catalog;
    public ReviewRounds(JdbcTemplate db,ReviewCatalog catalog){this.db=db;this.catalog=catalog;}
    static String key(){return UUID.randomUUID().toString();}
    @Transactional
    public Object create(Create body){
        require(body.requestId()!=null&&body.requestId().matches("[A-Za-z0-9_-]{12,80}"),"请重新提交抽样申请");
        String hash=Json.digest(body);
        var known=db.queryForList("SELECT id,request_hash FROM vl_check_round WHERE request_key=?",body.requestId());
        if(!known.isEmpty()){
            require(hash.equals(known.getFirst().get("request_hash")),"相同请求号不能用于其他抽样");
            return Map.of("id",known.getFirst().get("id"));
        }
        ReviewCatalog.checkSubject(body.subject());
        require(body.stratum()!=null&&Set.of("ANY","LOW","RISK").contains(body.stratum()),"请选择抽样区间");
        require(body.entries()!=null&&!body.entries().isEmpty()&&body.entries().size()<=200&&body.count()>0&&body.count()<=200,
                "请选 1 至 200 份录音，输入有效的抽查数量");
        var entries=new HashMap<String,Entry>();
        for(var e:body.entries())require(e!=null&&e.id()!=null&&entries.put(e.id(),e)==null,"请勿重复选择录音");
        var pool=new ArrayList<Window>();
        for(var d:catalog.documents()){
            var e=entries.remove(d.id());
            if(e==null)continue;
            if(d.body().path("version").asInt()!=e.version())throw new Problem(409,"录音已有新版本，请刷新后抽样");
            if("GAP".equals(body.subject())){
                require(e.index()==null&&body.stratum().equals("ANY"),"查漏只可按原声抽取");
                pool.addAll(gaps(d.body(),d.group()));continue;
            }
            var items=d.body().path("items");
            if(e.index()!=null)require(e.index()>=0&&e.index()<items.size(),"没有这个片段");
            for(int i=0;i<items.size();i++){
                if(e.index()!=null&&i!=e.index())continue;
                var v=items.get(i);
                if(v.path("status").asText().equals("excluded")||v.path("endMs").asInt()-v.path("startMs").asInt()>30000)continue;
                if(body.stratum().equals("LOW")&&!lowRisk(v)||body.stratum().equals("RISK")&&lowRisk(v))continue;
                pool.add(window(d.body(),i,body.subject(),d.group()));
            }
        }
        require(entries.isEmpty(),"有录音已不可用，请刷新");
        require(!pool.isEmpty(),"没有符合条件的片段或空白区间。请更换录音或筛选条件，长于 30 秒的片段请先拆分");
        List<Window> selected=ReviewCatalog.sample(pool,body.count());
        String id=save(body.requestId(),hash,Problem.label(body.title(),120,"抽审名称"),"MANUAL",body.subject(),
                body.stratum(),pool.size(),null,selected).id();
        return Map.of("id",id);
    }

    record Batch(String id,List<String> items){}
    Batch save(String request,String hash,String title,String kind,String subject,String stratum,int pool,String policy,List<Window> windows){
        require(!windows.isEmpty(),"当前没有可抽取的独立样本");
        catalog.checkVersions(windows);
        String id=key();
        db.update("""
            INSERT INTO vl_check_round(id,request_key,request_hash,title,kind,subject,stratum,pool_size,policy_id,seat_a,seat_b)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)
            """,id,request,hash,title,kind,subject,stratum,pool,policy,key(),key());
        if(policy!=null)db.update("UPDATE vl_check_round r JOIN vl_label_policy p ON r.policy_id=p.id SET r.epoch=p.epoch WHERE r.id=?",id);
        var ids=new ArrayList<String>();
        for(var w:windows){
            String code=key();ids.add(code);
            db.update("""
                INSERT INTO vl_check_item(id,round_id,seq,annotation_id,version,position_no,family_key,task,state)
                VALUES(?,?,?,?,?,?,?,?,'OPEN')
                """,code,id,ids.size(),w.id(),w.version(),w.index(),w.family(),Json.write(w));
        }
        return new Batch(id,ids);
    }
    public Object list(){
        return db.queryForList("""
            SELECT r.id,r.title,r.kind,r.subject,r.stratum,r.policy_id policyId,r.pool_size pool,r.created,
             COUNT(*) total,SUM(i.state IN ('AGREED','DECIDED')) done,SUM(i.state='CONFLICT') disputes,
             SUM(i.state='RECHECK') unsure,SUM(i.matches_reference=0) corrections,
             (SELECT COUNT(*) FROM vl_check_vote v JOIN vl_check_item b ON b.id=v.item_id
              WHERE b.round_id=r.id AND v.seat='A' AND v.stage='FINAL') aDone,
             (SELECT COUNT(*) FROM vl_check_vote v JOIN vl_check_item b ON b.id=v.item_id
              WHERE b.round_id=r.id AND v.seat='B' AND v.stage='FINAL') bDone
            FROM vl_check_round r JOIN vl_check_item i ON i.round_id=r.id GROUP BY r.id ORDER BY r.created DESC,r.id
            """);
    }
    public Object links(String id){
        var rows=db.queryForList("SELECT seat_a AS a,seat_b AS b FROM vl_check_round WHERE id=?",id);
        require(!rows.isEmpty(),"未找到盲审任务");
        return rows.getFirst();
    }
    public Object detail(String id){
        var rounds=db.queryForList("SELECT id,title,subject,kind,stratum,pool_size pool,policy_id policyId FROM vl_check_round WHERE id=?",id);
        require(!rounds.isEmpty(),"未找到盲审任务");
        var entries=db.queryForList("""
            SELECT i.id,i.seq,i.state,i.matches_reference matched,i.decision,i.task,
             (SELECT MAX(v.version) FROM vl_annotation v WHERE v.id=i.annotation_id) latest,
             EXISTS(SELECT 1 FROM vl_check_vote WHERE item_id=i.id AND seat='A' AND stage='FINAL') aDone,
             EXISTS(SELECT 1 FROM vl_check_vote WHERE item_id=i.id AND seat='B' AND stage='FINAL') bDone
            FROM vl_check_item i WHERE i.round_id=? ORDER BY seq
            """,id);
        var votes=db.queryForList("""
            SELECT v.item_id item,v.seat,v.stage,v.reviewer,v.choice,v.elapsed_ms elapsed,v.created
            FROM vl_check_vote v JOIN vl_check_item i ON i.id=v.item_id WHERE i.round_id=? AND i.state<>'OPEN'
            ORDER BY i.seq,v.seat,v.created
            """,id);
        Map<String,List<Map<String,Object>>> grouped=new HashMap<>();
        for(var v:votes){
            v.put("choice",Json.parse(v.get("choice").toString()));
            grouped.computeIfAbsent(v.get("item").toString(),k->new ArrayList<>()).add(v);
        }
        for(var e:entries){
            if(e.get("state").equals("OPEN")){
                e.remove("task");e.remove("latest");e.remove("decision");e.remove("matched");
            }else{
                e.put("task",Json.parse(e.get("task").toString()));
                if(e.get("decision")!=null)e.put("decision",Json.parse(e.get("decision").toString()));
                e.put("votes",grouped.getOrDefault(e.get("id").toString(),List.of()));
            }
        }
        return Map.of("round",rounds.getFirst(),"items",entries);
    }
    public JsonNode handoff(String id,String annotation){
        var rows=db.queryForList("""
            SELECT i.task,i.decision,r.subject FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
            WHERE i.id=? AND i.annotation_id=? AND i.state IN ('AGREED','DECIDED') AND r.kind='MANUAL'
            """,id,annotation);
        require(!rows.isEmpty(),"请先完成两份独立意见和必要的裁决");
        var row=rows.getFirst();
        var task=Json.read(row.get("task").toString(),Window.class);
        require(task.version()==db.queryForObject("SELECT max(version) FROM vl_annotation WHERE id=?",Integer.class,annotation),
                "标注已更新。可查看当时版本，请勿把旧意见套到新片段");
        return Json.MAPPER.valueToTree(Map.of("task",task,"decision",Json.parse(row.get("decision").toString()),"subject",row.get("subject")));
    }
}
