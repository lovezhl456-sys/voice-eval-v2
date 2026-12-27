package cn.voicelab.labeling.queue;

import cn.voicelab.common.Json;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.*;

/** 只返回已有题目的坐标和依据。未转题的录音不读历史，不读取音轨或对侧文字。 */
@Service
public class LabelWork {
    private final JdbcTemplate db;
    public LabelWork(JdbcTemplate db){this.db=db;}
    public record Range(String annotation,int version,int position,String sample,String action,boolean reply,
                        int fromMs,int toMs,ScopeEvidence.Coverage coverage){}
    public List<Range> ranges(){
        return db.query("""
            SELECT c.annotation_id,c.version,c.position_no,c.sample_id,c.start_ms,c.end_ms,
               a.payload,t.output_version,p.payload original,s.spec->>'$.rule' ruleJson
            FROM vl_label_case c JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version
            JOIN vl_sample s ON s.id=c.sample_id
            LEFT JOIN vl_label_task t ON t.id=a.payload->>'$.proposal' AND t.annotation_id=a.id AND t.state='COMPLETED'
            LEFT JOIN vl_annotation p ON p.id=a.id AND p.version=t.output_version AND p.kind='annotation'
            WHERE a.kind='annotation' AND NOT EXISTS(
             SELECT 1 FROM vl_annotation n WHERE n.id=a.id AND n.kind='annotation' AND n.version>a.version)
            ORDER BY c.annotation_id,c.position_no,c.sample_id
            """,(rs,row)->{
            var doc=Json.parse(rs.getString("payload"));
            String raw=rs.getString("original");
            int from=rs.getInt("start_ms"),to=rs.getInt("end_ms"),version=rs.getInt("version");
            var event=Json.parse(rs.getString("ruleJson")).path("labelEvent");
            return new Range(rs.getString("annotation_id"),version,rs.getInt("position_no"),rs.getString("sample_id"),
                    event.path("action").asText(),event.path("requireReply").asBoolean(),from,to,
                    ScopeEvidence.inspect(doc,version,raw==null?null:Json.parse(raw),rs.getInt("output_version"),from,to));
        });
    }
}
