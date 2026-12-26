package cn.voicelab.answers;

import cn.voicelab.answers.AnswerSources.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 报告只读取声音测量和有效分类。转写、备注、审核人和完整标注留在复核页。 */
@Service
public class AnswerOverview {
    private final AnswerSources sources;
    private final AssistedIndex assisted;
    private final JdbcTemplate db;
    private final VerifiedSignals signals;
    public AnswerOverview(AnswerSources sources,AssistedIndex assisted,JdbcTemplate db){
        this.sources=sources;
        this.assisted=assisted;
        this.db=db;
        this.signals=new VerifiedSignals(db);
    }
    record Status(String run,String model,String judge,String advice){}
    record Opinion(String id,String decision){}
    record Sound(String id,String sample,boolean required,String evidence,String action,boolean cut,Signal assistant){}
    public record Result(List<Sound> scans,List<Status> tasks,List<Opinion> reviews,Map<String,AssistedIndex.Finding> notes){}

    // 展示路径统一从同一读视图核验授权、音轨与标注。执行路径仍直接使用 AnswerSources。
    private List<Scan> scan(List<String> ids,Map<String,Input> inputs){
        var hits=signals.verified(inputs.values());
        var scans=new ArrayList<Scan>(ids.size());
        for(String id:ids){
            var input=inputs.get(id);
            var scan=sources.read(id,input,hits.get(id)).scan();
            if(!hits.containsKey(id))signals.remember(input,scan);
            scans.add(scan);
        }
        return scans;
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public List<Scan> scan(List<String> ids){
        AnswerSources.validate(ids,24);
        return scan(ids,sources.load(ids));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Result get(List<String> ids){
        AnswerSources.validate(ids,24);
        var inputs=sources.load(ids);
        var scans=new ArrayList<Sound>(ids.size());
        var notes=new HashMap<String,AssistedIndex.Finding>();
        var tokens=new LinkedHashMap<String,String>();
        for(var s:scan(ids,inputs)){
            scans.add(new Sound(s.id(),s.sample(),s.required(),s.evidence(),s.action(),s.cut(),s.assistant()));
            if(s.evidence().isBlank())continue;
            tokens.put(s.id(),s.evidence());
            assisted.match(s.id(),inputs.get(s.id()).mixed()).ifPresent(value->notes.put(s.id(),value));
        }
        if(tokens.isEmpty())return new Result(scans,List.of(),List.of(),notes);
        return withDecisions(scans,tokens,notes);
    }

    private Result withDecisions(List<Sound> scans,Map<String,String> tokens,Map<String,AssistedIndex.Finding> notes){
        String marks=String.join(",",Collections.nCopies(tokens.size(),"?"));
        var args=tokens.keySet().toArray();
        var tasks=new ArrayList<Status>();
        var reviews=new ArrayList<Opinion>();
        db.query("""
                SELECT run_id,evidence,asr_model,judge_hash,result->>'$.advice.status'
                FROM vl_answer_task WHERE state='DONE' AND result IS NOT NULL AND run_id IN (
                """+marks+") ORDER BY seq DESC",rs->{
            if(rs.getString(5)!=null&&Objects.equals(tokens.get(rs.getString(1)),rs.getString(2)))
                tasks.add(new Status(rs.getString(1),rs.getString(3),rs.getString(4),rs.getString(5)));
        },args);
        db.query("SELECT run_id,evidence,decision FROM vl_answer_review WHERE run_id IN ("+marks+") ORDER BY version DESC",rs->{
            if(Objects.equals(tokens.get(rs.getString(1)),rs.getString(2)))
                reviews.add(new Opinion(rs.getString(1),rs.getString(3)));
        },args);
        return new Result(scans,tasks,reviews,notes);
    }
}
