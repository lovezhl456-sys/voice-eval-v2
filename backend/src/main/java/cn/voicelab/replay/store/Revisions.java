package cn.voicelab.replay.store;

import cn.voicelab.common.*;
import cn.voicelab.replay.model.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import static cn.voicelab.common.Problem.require;

/** 场景及基线按修订保存。复制开始新的版本链，编辑只能基于原链最新修订。 */
@Service
public class Revisions {
    private final JdbcTemplate db;
    public Revisions(JdbcTemplate db){this.db=db;}
    public record Entry(String id,String family,int revision,String kind,String title,String parent,
                        String origin,String protocol,String fingerprint,String created,boolean latest){}
    public record Version(Entry entry,JsonNode body){}
    public record Change(String requestId,String title,String parent,boolean revise,JsonNode scene){}
    private static final String META="""
        SELECT v.id,v.family,v.revision,v.kind,v.title,v.parent_id,v.origin_id,v.protocol,v.fingerprint,v.created,
          NOT EXISTS(SELECT 1 FROM vl_media_revision w WHERE w.family=v.family AND w.revision>v.revision) AS latest
        """;
    private static Entry entry(java.sql.ResultSet r)throws java.sql.SQLException{
        return new Entry(r.getString(1),r.getString(2),r.getInt(3),r.getString(4),r.getString(5),
                r.getString(6),r.getString(7),r.getString(8),r.getString(9),r.getTimestamp(10).toInstant().toString(),r.getBoolean(11));
    }
    public static String id(String input){
        require(input!=null&&input.matches("[0-9a-f]{32}"),"记录编号无效");return input;
    }
    public static String ticket(String type,String request){
        require(request!=null&&request.matches("[a-zA-Z0-9_-]{12,80}"),"缺少本次请求编号");
        return Json.digest(List.of("media-v1",type,request)).substring(0,32);
    }
    public List<Entry> list(String kind,int page){
        require(page>=0&&page<=10000&&Set.of("SCENE","SUITE").contains(kind),"请选择场景或集合");
        return db.query(META+" FROM vl_media_revision v WHERE v.kind=? ORDER BY v.created DESC,v.id DESC LIMIT 40 OFFSET ?",
                (r,n)->entry(r),kind,page*40);
    }
    public record Card(Entry entry,int frames,int events,List<String> effects,String outcome,String run){}
    public List<Card> catalogue(int page,String protocol,String effect,int revision,String outcome){
        require(page>=0&&page<10000&&revision>=0,"请选择有效的页码和修订");
        StringBuilder sql=new StringBuilder(META).append("""
          ,v.body->>'$.frames',JSON_LENGTH(v.body,'$.events'),v.body->'$.faults[*].effect',r.outcome,r.id
          FROM vl_media_revision v LEFT JOIN vl_media_run r ON r.id=(
             SELECT z.id FROM vl_media_run z WHERE z.scene_id=v.id AND z.state<>'SKIPPED'
             ORDER BY z.updated DESC,z.id DESC LIMIT 1)
          WHERE v.kind='SCENE'
          """);
        List<Object> params=new ArrayList<>();
        if(!protocol.isBlank()){sql.append(" AND v.protocol=?");params.add(protocol);}
        if(!effect.isBlank()){sql.append(" AND JSON_CONTAINS(v.body->'$.faults',JSON_OBJECT('effect',?))");params.add(effect);}
        if(revision>0){sql.append(" AND v.revision=?");params.add(revision);}
        if("NONE".equals(outcome))sql.append(" AND r.id IS NULL");
        else if(!outcome.isBlank()){sql.append(" AND r.outcome=?");params.add(outcome);}
        sql.append(" ORDER BY v.created DESC,v.id DESC LIMIT 40 OFFSET ?");params.add(page*40);
        return db.query(sql.toString(),(r,i)->new Card(entry(r),r.getInt(12),r.getInt(13),
                r.getString(14)==null?List.of():List.of(Json.read(r.getString(14),String[].class)),r.getString(15),r.getString(16)),params.toArray());
    }
    public Version get(String identity,String kind){
        var rows=db.query(META+",v.body,v.signature FROM vl_media_revision v WHERE v.id=? AND v.kind=?",
                (r,n)->{
                    var item=entry(r);
                    var body=Json.parse(r.getString(12));
                    if("SCENE".equals(kind)){
                        var parsed=Scenes.parse(body);
                        require(parsed.identity().equals(item.fingerprint()),"场景输入指纹不一致");
                        String signature=Json.digest(Arrays.asList(item.kind(),item.title(),item.parent(),item.revision()>1,item.origin(),parsed));
                        require(signature.equals(r.getString(13)),"场景规则、父版本或输入已改变，请检查来源修订");
                    }
                    return new Version(item,body);
                },id(identity),kind);
        if(rows.isEmpty())throw new Problem(404,"未找到指定修订");
        return rows.getFirst();
    }
    public Scene scene(String id){return Scenes.parse(get(id,"SCENE").body());}
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Entry save(Change change){
        return sceneVersion(change,null);
    }
    Entry sceneVersion(Change change,String origin){
        var scene=Scenes.parse(change.scene());Scenes.plan(scene);
        return append("SCENE",change.requestId(),change.title(),change.parent(),change.revise(),origin,
                scene.protocol().name(),scene.identity(),scene);
    }
    Entry append(String kind,String request,String label,String parent,boolean revise,String origin,
                 String protocol,String hash,Object body){
        String title=Problem.label(label,120,"名称");
        String code=ticket("revision",request),text=Json.write(body);
        require(text.length()<=1_500_000,"单个修订过大，请减少事件");
        String signature=Json.digest(Arrays.asList(kind,title,parent,revise,origin,body));
        if(revise)require(parent!=null,"修改前须选择原修订");
        Entry prior=parent==null?null:get(parent,kind).entry();
        String family=revise?prior.family():code;
        int revision=revise?prior.revision()+1:1;
        if(revise)db.queryForObject("SELECT id FROM vl_media_revision WHERE id=? FOR UPDATE",String.class,parent);
        db.update("""
          INSERT INTO vl_media_revision(id,family,revision,kind,title,parent_id,origin_id,protocol,fingerprint,signature,body)
          VALUES(?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id
          """,code,family,revision,kind,title,parent,origin,protocol,hash,signature,text);
        var existing=db.query("SELECT signature FROM vl_media_revision WHERE id=? FOR UPDATE",(r,i)->r.getString(1),code);
        if(existing.isEmpty()||!signature.equals(existing.getFirst()))
            throw new Problem(409,"修订已更新或请求编号已使用，请刷新后按当前版本另存");
        return get(code,kind).entry();
    }
}
