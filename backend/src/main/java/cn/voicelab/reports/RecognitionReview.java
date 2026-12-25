package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.common.TranscriptScore;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

// 仅对有标注来源的识别题解释旧结果。按当时的用例读取参考，之后修改的标注不参与本次核对。
@Service
public final class RecognitionReview {
    private final JdbcTemplate db;
    public RecognitionReview(JdbcTemplate db){this.db=db;}
    public record Check(String id,String reference,String annotation,int version,int index,String source,
                        TranscriptScore score,boolean notation,String notice){}

    public List<Check> review(List<String> ids){
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=64&&new HashSet<>(ids).size()==ids.size()
                &&ids.stream().allMatch(k->k!=null&&!k.isBlank()&&k.length()<=80),"请选 1 至 64 条不同的识别记录");
        var checks=new HashMap<String,Check>();
        // 一通可能沿用另一通的录音，将同一用例的多个反向链接合并，按最早生成版本定位。
        db.query("""
            SELECT r.id,r.status,r.result->>'$.heard' heard,r.result->>'$.verdict' verdict,
                s.spec->>'$.rule' criteria,c.annotation_id,c.version,c.position_no,
                JSON_UNQUOTE(JSON_EXTRACT(a.payload,CONCAT('$.items[',c.position_no,'].reviewSources.text'))) AS source
            FROM vl_run r JOIN vl_sample s ON r.sample_id=s.id JOIN vl_label_case c ON c.sample_id=s.id
            JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version
            WHERE s.source='USER' AND r.id IN (
            """+String.join(",",Collections.nCopies(ids.size(),"?"))+") ORDER BY c.created,c.version,c.annotation_id,c.position_no",
            rs->{
                var id=rs.getString("id");
                if(checks.containsKey(id))return;
                var event=Json.parse(rs.getString("criteria")).path("labelEvent");
                if(!"ASR".equals(event.path("action").asText()))return;
                checks.put(id,explain(id,event.path("reference").asText(""),rs.getString("annotation_id"),
                        rs.getInt("version"),rs.getInt("position_no"),rs.getString("source"),rs.getString("status"),
                        rs.getString("verdict"),rs.getString("heard")));
            },ids.toArray());
        require(checks.size()==ids.size(),"请只选择有原始标注可追溯的识别用例");
        return ids.stream().map(checks::get).toList();
    }
    record Assessment(TranscriptScore score,String reason){}
    static Assessment assess(String ref,String state,String verdict,String heard){
        TranscriptScore score=null;
        String reason="";
        if(!"DONE".equals(state))reason="执行未完成";
        else if("REVIEW".equals(verdict))reason="缺少可核对的终稿或参考";
        else {
            var value=TranscriptScore.compare(ref,heard);
            if(value==null)reason="缺少可核对的终稿或参考";
            else if(!(value.edits()==0?"PASS":"WRONG").equals(verdict))reason="与原判不一致，请复核";
            else score=value;
        }
        return new Assessment(score,reason);
    }
    static Check explain(String id,String ref,String label,int version,int index,String source,String state,String verdict,String heard){
        var checked=assess(ref,state,verdict,heard);
        var score=checked.score();
        // 旧资料没有来源字段，不能根据登录名或标注状态推断已由本人审核。
        String basis=Set.of("manual","assisted","reference").contains(Objects.toString(source,""))?source:"unspecified";
        return new Check(id,ref,label,version,index,basis,score,score!=null&&score.edits()>0&&
                TranscriptScore.digitNotation(ref,heard),checked.reason());
    }
}
