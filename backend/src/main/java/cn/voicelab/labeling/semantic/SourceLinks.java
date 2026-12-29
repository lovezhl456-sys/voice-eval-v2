package cn.voicelab.labeling.semantic;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.labeling.BatchCases;
import cn.voicelab.library.Sample;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** 一次查询当前清单的标注来源。旧版本、关联歧义和盲审未决只提示，不按名称推测。 */
@Repository
public class SourceLinks {
    private final JdbcTemplate db;
    public SourceLinks(JdbcTemplate db){this.db=db;}
    public record Link(String state,SemanticInput.Source source){}
    public Map<String,Link> read(Map<String,Sample> samples){
        if(samples.isEmpty())return Map.of();
        var result=new LinkedHashMap<String,Link>();
        String ids=String.join(",",Collections.nCopies(samples.size(),"?"));
        db.query("""
            SELECT c.sample_id,c.annotation_id,c.version,c.position_no,c.start_ms,c.end_ms,
                   a.payload,p.payload,t.output_version,
                   EXISTS(SELECT 1 FROM vl_annotation n WHERE n.id=c.annotation_id AND n.kind='annotation'
                          AND n.version>c.version) stale,
                   EXISTS(SELECT 1 FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
                          WHERE i.annotation_id=c.annotation_id AND i.version=c.version
                            AND i.position_no IN (-1,c.position_no) AND r.kind='MANUAL'
                            AND r.subject IN ('GAP','BOUNDARY','TURN')
                            AND (i.state NOT IN ('AGREED','DECIDED') OR i.matches_reference=0)) contested
            FROM vl_label_case c
            LEFT JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version AND a.kind='annotation'
            LEFT JOIN vl_label_task t ON t.id=a.payload->>'$.proposal' AND t.annotation_id=a.id AND t.state='COMPLETED'
            LEFT JOIN vl_annotation p ON p.id=a.id AND p.version=t.output_version AND p.kind='annotation'
            WHERE c.sample_id IN (%s)
            """.formatted(ids),rs->{
                String key=rs.getString(1);
                if(result.containsKey(key)){result.put(key,new Link("AMBIGUOUS",null));return;}
                if(rs.getBoolean(10)||rs.getString(7)==null){result.put(key,new Link("STALE",null));return;}
                var doc=Json.parse(rs.getString(7));
                if(rs.getBoolean(11)||doc.path("allowed").asBoolean(true)||
                        !Set.of("dev","evaluation","holdout").contains(doc.path("split").asText())){
                    result.put(key,new Link("BLOCKED",null));return;
                }
                var sample=samples.get(key);
                if(sample.spec().rule()==null||!sample.spec().rule().contains("\"labelEvent\"")){
                    result.put(key,new Link("UNRELATED",null));return;
                }
                try{
                    var choice=BatchCases.recorded(rs.getString(2),rs.getInt(3),rs.getInt(4),rs.getInt(5),rs.getInt(6),sample,doc);
                    var prior=rs.getString(8);
                    var source=SemanticInput.project(choice,doc,prior==null?null:Json.parse(prior),rs.getInt(9));
                    result.put(key,source.reply()?new Link("CURRENT",source):new Link("UNRELATED",null));
                }catch(Problem invalid){result.put(key,new Link("STALE",null));}
            },samples.keySet().toArray());
        for(String id:samples.keySet())result.putIfAbsent(id,new Link("MISSING",null));
        return result;
    }
}
