package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.quality.ReviewRules.*;

// 录音、已有同源组、通话来源和用户提供的说话人代号中任一相同，都按同一组计算。
@Repository
class ReviewCatalog {
    private final JdbcTemplate db;
    ReviewCatalog(JdbcTemplate db){this.db=db;}

    record Scope(String language,String quality,String scene,String source,String field,String engine,String revision,String rule){}
    record Pool(Scope scope,List<Window> holdout,List<Window> live){}
    record Doc(ObjectNode body,String group,String engine,String revision,boolean used,boolean shared){
        String id(){return body.path("id").asText();}
        String split(){return body.path("split").asText();}
    }
    private record Raw(ObjectNode doc,String engine,String revision,boolean used,String key){}
    private static final class Groups {
        private final Map<String,String> links=new HashMap<>();
        String root(String s){
            String cursor=s;
            while(!links.getOrDefault(cursor,cursor).equals(cursor))cursor=links.get(cursor);
            if(!s.equals(cursor))links.put(s,cursor);
            return cursor;
        }
        void join(String a,String b){
            String x=root(a),y=root(b);
            if(x.compareTo(y)<0)links.put(y,x);else if(!x.equals(y))links.put(x,y);
        }
    }
    List<Doc> documents(){
        var groups=new Groups();
        List<Raw> data=db.query("""
          SELECT a.payload,a.version,t.engine,t.metadata->>'$.revision' revision,f.family,
            EXISTS(SELECT 1 FROM vl_run r WHERE r.sample_id=s.id) usedBefore,s.source origin,
            EXISTS(SELECT 1 FROM vl_label_case l WHERE l.annotation_id=a.id) converted
          FROM vl_annotation a
          JOIN (SELECT id,max(version) v FROM vl_annotation WHERE kind='annotation' GROUP BY id) m ON a.id=m.id AND a.version=m.v
          LEFT JOIN vl_sample s ON s.id=a.payload->>'$.source'
          LEFT JOIN vl_family_member f ON f.sample_id=s.id
          LEFT JOIN vl_label_task t ON t.id=a.payload->>'$.proposal' AND t.annotation_id=a.id AND t.state='COMPLETED'
          ORDER BY a.id
          """,(r,n)->{
            ObjectNode d=(ObjectNode)Json.parse(r.getString("payload"));d.put("version",r.getInt("version"));
            String key="track:"+d.path("track").asText();
            if(!d.path("other").asText("").isBlank())groups.join(key,"track:"+d.path("other").asText());
            if(!d.path("speaker").asText("").isBlank())groups.join(key,"group:"+normal(d.path("speaker").asText()));
            if(r.getString("family")!=null)groups.join(key,"family:"+r.getString("family"));
            if(!"LIVE".equals(r.getString("origin"))&&!d.path("source").asText("").isBlank())
                groups.join(key,"source:"+d.path("source").asText());
            return new Raw(d,r.getString("engine"),r.getString("revision"),r.getBoolean("usedBefore")||r.getBoolean("converted"),key);
        });
        // 即使同一录音换了批次或登记方式，已经用于正式回放的原件也不能成为新的独立留出证据。
        Set<String> usedTracks=new HashSet<>(db.queryForList("""
            SELECT DISTINCT j.clip FROM vl_sample s
            JOIN JSON_TABLE(s.spec,'$.clips[*]' COLUMNS(clip VARCHAR(80) PATH '$')) j
            WHERE EXISTS(SELECT 1 FROM vl_run r WHERE r.sample_id=s.id)
            """,String.class));
        db.query("""
            SELECT DISTINCT a.payload->>'$.track',a.payload->>'$.speaker' FROM vl_annotation a
            WHERE a.kind='annotation' AND LENGTH(a.payload->>'$.speaker')>0
            """,r->{groups.join("track:"+r.getString(1),"group:"+normal(r.getString(2)));});
        Set<String> used=new HashSet<>();
        Map<String,Set<String>> usage=new HashMap<>();
        for(var d:data){
            String g=groups.root(d.key());
            if(d.used()||usedTracks.contains(d.doc().path("track").asText())
                    ||usedTracks.contains(d.doc().path("other").asText("")))used.add(g);
            usage.computeIfAbsent(g,k->new HashSet<>()).add(d.doc().path("split").asText());
        }
        return data.stream().map(d->{
            String g=groups.root(d.key());
            return new Doc(d.doc(),Json.digest(g),d.engine(),d.revision(),used.contains(g),usage.get(g).size()>1);
        }).toList();
    }
    Map<String,Pool> pools(){
        var result=new LinkedHashMap<String,Pool>();
        for(var row:documents()){
            var d=row.body();
            if(row.revision()==null||row.engine()==null||row.shared()||row.split().equals("train")||d.path("allowed").asBoolean()
                ||d.path("quality").asText("").isBlank()||d.path("scene").asText("").isBlank())continue;
            boolean holdout="holdout".equals(row.split());
            if(holdout&&row.used()||!holdout&&!Set.of("dev","evaluation").contains(row.split()))continue;
            var items=d.path("items");
            for(int i=0;i<items.size();i++){
                var v=items.get(i);
                if(!v.path("machine").asBoolean()||!"pending".equals(v.path("status").asText())||!lowRisk(v)
                    ||!d.path("proposal").equals(v.path("suggestion"))||v.path("startMs").asInt()<140||
                       d.path("durationMs").asInt()-v.path("endMs").asInt()<140)continue;
                for(String field:List.of("BOUNDARY","TAG")){
                    if(field.equals("TAG")&&(v.path("text").asText("").isBlank()||!"local".equals(row.engine())||
                         !v.path("risks").isEmpty()))continue;
                    Scope scope=new Scope(d.path("lang").asText().toLowerCase(Locale.ROOT),d.path("quality").asText(),
                         d.path("scene").asText(),d.path("sourceType").asText(),field,row.engine(),row.revision(),"low-risk-v1");
                    var pool=result.computeIfAbsent(Json.digest(scope),k->new Pool(scope,new ArrayList<>(),new ArrayList<>()));
                    (holdout?pool.holdout():pool.live()).add(window(d,i,field,row.group()));
                }
            }
        }
        return result;
    }
    static List<Window> sample(List<Window> source,int max){
        var groups=new HashMap<String,List<Window>>();
        for(var w:source)groups.computeIfAbsent(w.family(),k->new ArrayList<>()).add(w);
        List<List<Window>> options=new ArrayList<>(groups.values());
        Collections.shuffle(options);
        var random=new Random();
        return options.stream().limit(max).map(list->list.get(random.nextInt(list.size()))).toList();
    }
    void checkVersions(List<Window> list){
        var versions=new TreeMap<String,Integer>();
        for(var w:list)versions.put(w.id(),w.version());
        for(var entry:versions.entrySet()){
            var result=db.queryForList("SELECT version FROM vl_annotation WHERE id=? ORDER BY version DESC LIMIT 1 FOR UPDATE",Integer.class,entry.getKey());
            if(result.isEmpty()||!result.getFirst().equals(entry.getValue()))throw new Problem(409,"抽样来源已有新版本，请重新选择");
        }
    }
    static void checkSubject(String field){
        require(field!=null&&SUBJECTS.contains(field),"请选择核对内容");
    }
}
