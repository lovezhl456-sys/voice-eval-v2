package cn.voicelab.labeling;

import cn.voicelab.common.*;
import cn.voicelab.library.MaterialCatalog;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

// 只读对照本机预标的机器原件。上传录音即使与公开原声完全相同，也不改写来源或产生转题签名。
@Service
public class PrelabelEffects {
    private final JdbcTemplate db;
    private final MaterialCatalog catalog;
    private final MaterialReferences references;
    private final LabelTasks tasks;
    public PrelabelEffects(JdbcTemplate db,MaterialCatalog catalog,MaterialReferences references,LabelTasks tasks){
        this.db=db;this.catalog=catalog;this.references=references;this.tasks=tasks;
    }
    public record Batch(String task,String title,int total,int completed,long created,Long elapsed){}
    public record Reading(String text,TranscriptScore score,String check,List<Integer> starts,boolean notation){}
    public record Result(String id,String title,int version,String state,String number,String track,int duration,boolean uploaded,
                         String reference,Reading prediction,Reading first,String notice){}
    public record Report(List<Batch> batches,String task,List<Result> rows){}
    private record Input(String id,String task,String first,String title,int version,int latest,String state,JsonNode doc){
        String track(){return doc.path("track").asText("");}
    }

    @Transactional(readOnly=true)
    public Report read(String task){
        require(catalog.enabled(),"当前实例未启用公开基准");
        var groups=db.query("""
                SELECT MIN(t.id),MIN(a.payload->>'$.batch'),COUNT(*),SUM(t.state='COMPLETED'),
                       UNIX_TIMESTAMP(MIN(t.created))*1000,
                       CASE WHEN SUM(t.state NOT IN ('COMPLETED','FAILED'))=0
                            THEN TIMESTAMPDIFF(MICROSECOND,MIN(t.created),MAX(t.updated)) DIV 1000 END
                FROM vl_label_task t JOIN vl_annotation a ON a.id=t.annotation_id AND a.version=t.base_version
                WHERE t.engine='local' AND a.kind='annotation'
                GROUP BY t.request_id ORDER BY MAX(t.created) DESC,MIN(t.id)
                """,(r,n)->new Batch(r.getString(1),r.getString(2),r.getInt(3),r.getInt(4),r.getLong(5),r.getObject(6,Long.class)));
        if(groups.isEmpty()&&task.isEmpty())return new Report(List.of(),"",List.of());
        String anchor=task.isEmpty()?groups.getFirst().task():db.queryForObject("""
                SELECT MIN(t.id) FROM vl_label_task f JOIN vl_label_task t
                ON t.request_id=f.request_id AND t.engine='local' WHERE f.id=? AND f.engine='local'
                """,String.class,task);
        require(groups.stream().anyMatch(b->b.task().equals(anchor)),"找不到所选预标批次，请重新选择");
        var inputs=db.query("""
                SELECT t.annotation_id,t.id,
                  (SELECT f.id FROM vl_label_task f JOIN vl_annotation d ON d.id=f.annotation_id AND d.version=f.base_version
                   WHERE f.annotation_id=t.annotation_id AND f.engine='local' AND f.state='COMPLETED'
                     AND f.created<t.created AND d.payload->>'$.track'=a.payload->>'$.track'
                   ORDER BY f.created,f.id LIMIT 1),
                  a.title,COALESCE(t.output_version,t.base_version),
                  (SELECT MAX(v.version) FROM vl_annotation v WHERE v.id=t.annotation_id),t.state,a.payload
                FROM vl_label_task anchor JOIN vl_label_task t ON t.request_id=anchor.request_id AND t.engine='local'
                JOIN vl_annotation a ON a.id=t.annotation_id AND a.version=t.base_version AND a.kind='annotation'
                WHERE anchor.id=? AND anchor.engine='local'
                ORDER BY a.title,t.annotation_id
                """,(r,n)->new Input(r.getString(1),r.getString(2),r.getString(3),r.getString(4),
                        r.getInt(5),r.getInt(6),r.getString(7),Json.parse(r.getString(8))),anchor);
        require(!inputs.isEmpty()&&inputs.size()<=200,"预标批次记录不完整或超出单次范围，请分批核对");
        var tracks=inputs.stream().filter(i->eligible(i.doc())).map(Input::track).distinct().toList();
        var materials=byTrack(tracks);
        var rows=inputs.stream().map(i->result(i,materials.getOrDefault(i.track(),List.of()))).toList();
        return new Report(groups,anchor,rows);
    }

    static boolean eligible(JsonNode doc){
        return "evaluation".equals(doc.path("split").asText())&&!doc.path("allowed").asBoolean(true)
                &&"zh".equals(doc.path("lang").asText())&&doc.path("other").asText("").isBlank()
                &&Set.of("material","upload").contains(doc.path("sourceType").asText())
                &&doc.path("track").asText().matches("[a-f0-9]{64}");
    }

    private Map<String,List<JsonNode>> byTrack(List<String> hashes){
        var result=new HashMap<String,List<JsonNode>>();
        if(hashes.isEmpty())return result;
        String marks=String.join(",",Collections.nCopies(hashes.size(),"?"));
        var data=db.query("""
                SELECT payload FROM vl_material WHERE recorded=1 AND lang='zh'
                  AND JSON_LENGTH(payload,'$.clips')=1 AND payload->>'$.clips[0].hash' IN (%s)
                """.formatted(marks),(r,n)->Json.parse(r.getString(1)),hashes.toArray());
        for(var item:data)result.computeIfAbsent(item.at("/clips/0/hash").asText(),k->new ArrayList<>()).add(item);
        return result;
    }
    static JsonNode original(JsonNode doc,List<JsonNode> matches){
        require(eligible(doc),"只核对中文单轨评测录音");
        require(!matches.isEmpty(),"本机原集未找到相同音轨");
        String track=doc.path("track").asText();
        if("upload".equals(doc.path("sourceType").asText())){
            require(matches.size()==1,"同一音轨对应多道原题，不能确定原文");
            var row=matches.getFirst();
            require(track.equals(row.at("/clips/0/hash").asText()),"音轨不一致");
            return row;
        }
        var source=doc.path("sourceMaterial");
        String material=source.path("id").asText("");
        require(!material.isBlank()&&("material:"+material).equals(doc.path("source").asText())
                &&source.path("index").asInt(-1)==0,"原集来源不完整");
        var row=matches.stream().filter(v->material.equals(v.path("id").asText())).findFirst()
                .orElseThrow(()->new Problem("没有找到建档时的原题"));
        MaterialReferences.verifySource(source,track,row);
        return row;
    }

    private Result result(Input item,List<JsonNode> matches){
        try{
            require("COMPLETED".equals(item.state()),"本次预标未完成");
            var material=original(item.doc(),matches);
            // 复听链接固定在该次产出或起始版本，争议和在途任务按当前状态检查。
            require(!references.blocked(item.id(),item.latest()),"有在途预标或待处理质检");
            String ref=MaterialReferences.transcript(material);
            var current=reading(ref,tasks.parts(item.id(),item.task()));
            require(current!=null,"预标没有可比较的文字");
            var first=item.first()==null?null:reading(ref,tasks.parts(item.id(),item.first()));
            return new Result(item.id(),item.title(),item.version(),item.state(),material.at("/cn/number").asText(),
                    item.track(),item.doc().path("durationMs").asInt(),"upload".equals(item.doc().path("sourceType").asText()),ref,current,first,"");
        }catch(Problem e){
            return new Result(item.id(),item.title(),item.version(),item.state(),"","",0,false,"",null,null,e.getMessage());
        }
    }
    static Reading reading(String reference,List<JsonNode> parts){
        if(parts.stream().anyMatch(p->!p.path("machine").asBoolean()))return null;
        var p=MaterialReferences.prediction(parts);
        var score=TranscriptScore.compare(reference,p.text());
        return score==null?null:new Reading(p.text(),score,p.check(),p.starts(),
                score.edits()>0&&TranscriptScore.digitNotation(reference,p.text()));
    }
}
