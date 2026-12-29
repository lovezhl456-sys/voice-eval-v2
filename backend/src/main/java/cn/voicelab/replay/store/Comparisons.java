package cn.voicelab.replay.store;

import cn.voicelab.common.*;
import cn.voicelab.replay.compare.TrialDiff;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 手工对照按双侧原投递和原证据指纹固定，重开时校验。 */
@Service("mediaComparisons")
public final class Comparisons {
    public record Pair(String requestId,String left,String right){}
    public record Item(String id,String left,String right,String leftHash,String rightHash,TrialDiff result,String created,boolean valid){}
    private final RunStore runs;
    private final JdbcTemplate db;
    public Comparisons(RunStore runs,JdbcTemplate db){this.runs=runs;this.db=db;}
    public TrialDiff compare(String left,String right){
        var a=runs.read(left);var b=runs.read(right);
        return TrialDiff.between(a.scene(),a.trial(),a.entry().build().digest(),b.scene(),b.trial(),b.entry().build().digest());
    }
    public Item create(Pair pair){
        String id=Revisions.ticket("comparison",pair.requestId());
        require(!Objects.equals(pair.left(),pair.right()),"请选择两次不同投递");
        var a=runs.one(pair.left());var b=runs.one(pair.right());
        var difference=compare(a.id(),b.id());
        db.update("""
            INSERT INTO vl_media_comparison(id,left_run,right_run,left_hash,right_hash,result)
            VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id
            """,id,a.id(),b.id(),a.fingerprint(),b.fingerprint(),Json.write(difference));
        var found=list(0,id).getFirst();
        if(!a.id().equals(found.left())||!b.id().equals(found.right()))throw new Problem(409,"请求已用于其他投递对照");
        return found;
    }
    public List<Item> list(int page,String match){
        require(page>=0&&page<10000,"对照页码无效");
        return db.query("""
            SELECT p.*,p.left_hash=a.evidence_hash AND p.right_hash=b.evidence_hash valid
            FROM vl_media_comparison p JOIN vl_media_run a ON p.left_run=a.id JOIN vl_media_run b ON p.right_run=b.id
            WHERE (?='' OR p.id=?) ORDER BY p.created DESC,p.id DESC LIMIT 40 OFFSET ?
            """,(r,n)->new Item(r.getString("id"),r.getString("left_run"),r.getString("right_run"),r.getString("left_hash"),
                r.getString("right_hash"),Json.read(r.getString("result"),TrialDiff.class),r.getTimestamp("created").toInstant().toString(),r.getBoolean("valid")),
                match,match,page*40);
    }
}
