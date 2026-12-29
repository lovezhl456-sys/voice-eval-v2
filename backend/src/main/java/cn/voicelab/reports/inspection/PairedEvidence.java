package cn.voicelab.reports.inspection;

import cn.voicelab.answers.semantics.SemanticLinks;
import cn.voicelab.library.InputIdentity;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

/** 读取选定原投递的身份、独立输入和标注状态。无需再次生成报告或读取音轨。 */
@Service
public class PairedEvidence {
    private final JdbcTemplate db;
    private final Library library;
    private final SemanticLinks links;
    public PairedEvidence(JdbcTemplate db,Library library,SemanticLinks links){
        this.db=db;this.library=library;this.links=links;
    }
    record Binding(String run,String job,String slot,String target,String sample,int round,String input,int turns){}
    public record Summary(List<Binding> bindings,List<SemanticLinks.Summary> sources){}
    private record Original(String run,String job,String slot,String target,String sample,int round,String route,String kind){}

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Summary summary(List<String> ids){
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=200&&new HashSet<>(ids).size()==ids.size()
                &&ids.stream().allMatch(Verification::id),"请选择 1 至 200 通不同的原始投递");
        var deliveries=db.query("""
                SELECT r.id,r.job_id,r.slot,r.target_id,r.sample_id,r.round_no,j.mode,t.kind
                FROM vl_run r JOIN vl_job j ON j.id=r.job_id JOIN vl_target t ON t.id=r.target_id
                WHERE j.scope='FIXED' AND r.reused_id IS NULL AND r.id IN (%s)
                """.formatted(String.join(",",Collections.nCopies(ids.size(),"?"))),
                (rs,i)->new Original(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                        rs.getString(5),rs.getInt(6),rs.getString(7),rs.getString(8)),ids.toArray());
        require(deliveries.size()==ids.size(),"原始投递不完整，请重新核对范围");
        var samples=new LinkedHashMap<String,Sample>();
        for(var s:library.ordered(deliveries.stream().map(Original::sample).distinct().toList()))samples.put(s.id(),s);
        var bindings=deliveries.stream().map(r->{
            var s=samples.get(r.sample());
            return new Binding(r.run(),r.job(),r.slot(),r.target(),s.id(),r.round(),
                    InputIdentity.key(s.spec(),s.mode(),r.route(),r.kind()),s.spec().clips().size());
        }).toList();
        return new Summary(bindings,links.summaries(samples));
    }
}
