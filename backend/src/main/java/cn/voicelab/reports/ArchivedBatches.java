package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.reports.BatchSource.*;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 仅在一次比较请求内复用归档解析和原题映射，新增录音可在下一次请求中立即匹配。
final class ArchivedBatches {
    private final JdbcTemplate db;
    private final Map<String,JsonNode> documents=new HashMap<>();
    private Map<String,String> mapped;
    ArchivedBatches(JdbcTemplate db){this.db=db;}

    static List<Object> choices(JdbcTemplate db){
        var result=new ArrayList<Object>();
        db.query("SELECT route,title,payload FROM vl_archive WHERE category='分项报告' ORDER BY recorded DESC",rs->{
            var groups=Json.parse(rs.getString("payload")).path("groups");
            var slots=new LinkedHashMap<String,String>();
            for(var group:groups)group.path("arms").fieldNames().forEachRemaining(k->slots.put(k,k));
            if(!slots.isEmpty())result.add(Map.of("id",rs.getString(1),"title",rs.getString(2),"scope","V8","mode","ARCHIVE","slots",slots));
        });
        db.query("""
            SELECT a.route,a.title,a.payload FROM vl_archive a
            LEFT JOIN vl_archive b ON b.route=CONCAT('benchmark/',SUBSTRING(a.route,7))
            WHERE a.category='批次' AND b.route IS NULL ORDER BY a.recorded DESC
            """,rs->{
            Map<String,String> slots=new LinkedHashMap<>();
            for(var item:Json.parse(rs.getString("payload")).path("results")){
                String name=item.path("engine").asText("");
                if(!name.isBlank())slots.put(name,name);
            }
            if(!slots.isEmpty())result.add(Map.of("id",rs.getString(1),"title",rs.getString(2),"scope","V8","mode","ARCHIVE","slots",slots));
        });
        return List.copyOf(result);
    }

    private Map<String,String> samples(){
        if(mapped==null){
            mapped=new HashMap<>();
            db.query("SELECT fingerprint,id FROM vl_sample WHERE source IN ('USER','BENCH')",rs->{
                mapped.put(rs.getString(1),rs.getString(2));
            });
        }
        return mapped;
    }

    private Map<String,JsonNode> loadCalls(JsonNode doc,String slot){
        var keys=new ArrayList<String>();
        for(var row:doc.path("results"))if(slot.equals(row.path("engine").asText()))
            keys.add("detail/"+row.path("id").asText());
        var calls=new HashMap<String,JsonNode>();
        for(int i=0;i<keys.size();i+=250){
            var page=keys.subList(i,Math.min(i+250,keys.size()));
            var bind=String.join(",",Collections.nCopies(page.size(),"?"));
            db.query("SELECT route,payload FROM vl_archive WHERE category='通话' AND route IN ("+bind+")",
                    rs->{calls.put(rs.getString(1),Json.parse(rs.getString(2)));},page.toArray());
        }
        return calls;
    }

    private JsonNode document(String job,String category){
        return documents.computeIfAbsent(job,key->{
            var rows=db.queryForList("SELECT payload FROM vl_archive WHERE route=? AND category=?",String.class,key,category);
            require(!rows.isEmpty(),"未找到该历史批次");
            return Json.parse(rows.get(0));
        });
    }

    Batch oldBatch(Line line){
        var doc=document(line.job(),"批次");
        var calls=loadCalls(doc,line.slot());
        var items=new LinkedHashMap<String,Entry>();
        for(var result:doc.path("results")){
            if(!line.slot().equals(result.path("engine").asText()))continue;
            String id=result.path("id").asText();
            var recording=calls.getOrDefault("detail/"+id,Json.MAPPER.createObjectNode());
            var fp=recording.path("fingerprint").asText("");
            if(fp.isBlank())fp="unmatched-"+line.job()+"-"+items.size();
            var sample=samples().getOrDefault(fp,"");
            String state=switch(recording.path("status").asText()){
                case "completed" ->"DONE";case "failed" ->"FAILED";default ->"CANCELLED";
            };
            var waits=new ArrayList<Integer>();
            Boolean hit=null;
            if(state.equals("DONE"))for(var t:recording.path("turns")){
                var w=t.path("voice_wait_s");
                waits.add(w.isNumber()?(int)Math.round(w.asDouble()*1000):null);
                hit=t.path("content_match").isBoolean()?t.path("content_match").asBoolean():null;
            }
            var e=new Entry(!calls.containsKey("detail/"+id)?"":id,sample,recording.path("title").asText("旧版记录"),"V8",
                recording.path("mode").asText(),fp,result.path("round").asInt(1),state,"V8",hit,null,
                waits,null,0,(int)(recording.path("duration").asDouble()*1000),false,false,0,null,null,Map.of(),fp,ReviewEvidence.NONE);
            require(items.put(e.key(),e)==null,"该旧批次存在重复的输入与轮次，不能直接比较");
        }
        require(!items.isEmpty(),"未找到可比较的批次版本");
        return new Batch(line,doc.path("name").asText(),line.slot(),"V8","ARCHIVE","V8 批次","V8",0,0,items);
    }

    Batch archive(Line line){
        var d=document(line.job(),"分项报告");
        var data=new LinkedHashMap<String,Entry>();
        for(var g:d.path("groups")){
            var arm=g.path("arms").path(line.slot());
            if(arm.isMissingNode())continue;
            String fp=g.path("fingerprint").asText("");
            if(fp.isBlank())fp="unknown-"+line.job()+"-"+data.size();
            var waits=new ArrayList<Integer>();
            if(arm.path("status").asText().equals("completed"))for(var w:arm.path("waits"))
                waits.add(w.isNumber()?(int)Math.round(1000*w.asDouble()):null);
            Boolean hit=arm.path("match").isBoolean()?arm.path("match").asBoolean():null;
            String state=switch(arm.path("status").asText()){case "completed"->"DONE";case "failed"->"FAILED";default->"CANCELLED";};
            String sample=samples().getOrDefault(fp,"");
            var item=new Entry(arm.path("id").asText(""),sample,g.path("title").asText(),g.path("suite").asText(),
                g.path("mode").asText().toUpperCase(Locale.ROOT),fp,g.path("round").asInt(1),state,"V8",hit,
                null,waits,null,0,0,false,false,0,null,null,Map.of(),fp,ReviewEvidence.NONE);
            require(data.put(item.key(),item)==null,"旧版报告包含重复题次，无法唯一配对");
        }
        require(!data.isEmpty(),"该历史报告没有所选架构");
        return new Batch(line,d.path("name").asText(),line.slot(),"V8","ARCHIVE",
                d.path("capture_version").asText("V8"),"V8",0,0,data);
    }
}
